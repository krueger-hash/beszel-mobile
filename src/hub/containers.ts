/**
 * Every container of the active hub, kept live only while a screen needs it.
 *
 * Hubs write containers straight to their database, so PocketBase sends no live events for
 * them. Instead, like the web dashboard, this module loads all containers once and then
 * reloads the containers of each system whose own record changed, which happens whenever
 * its agent reports (about once a minute). Changes are batched, and only containers whose
 * values changed get a new object, so one changed container re-renders one row.
 *
 * The last containers are saved per hub, under the hub's storage prefix, so removing the hub
 * clears them. Info and logs are fetched on demand and never saved: they can hold secrets.
 */
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { createStore } from 'zustand/vanilla';

import {
  CONTAINER_FIELDS,
  cleanLogs,
  dropStale,
  isContainer,
  isContainerRecord,
  parseContainerInfo,
  pocketBaseDate,
  toContainer,
  toHistory,
  type ContainerStatsRecord,
} from './containers-records';
import type {
  Container,
  ContainerDetailProblem,
  ContainerDetailResult,
  ContainerHistory,
  ContainerHistoryRange,
  ContainerInfo,
  ContainerLogs,
  ContainerRef,
  ContainersStatus,
} from './containers-types';
import type { HubCore } from './hub';
import { listAll, type Feed, type FeedContext, type RequestResult } from './session';
import type { KeyValueStore } from './storage';
import type { ActionProblem } from './types';

export interface ContainersState extends ContainersStatus {
  /** The hub whose containers are held, or null. */
  hubId: string | null;
  containers: Readonly<Record<string, Container>>;
}

export interface Containers {
  /**
   * Keeps containers live while the calling component is mounted and `active` is true. Pass
   * whether the screen is focused: tabs stay mounted after you leave them.
   */
  useLive(active?: boolean): void;
  /** Every container by id. */
  useAll(): Readonly<Record<string, Container>>;
  useContainer(id: string): Container | undefined;
  useStatus(): ContainersStatus;
  /** Loads every container again now. */
  refresh(): Promise<void>;
  /** What Docker reports about a container. Keep it in memory only. */
  fetchInfo(container: ContainerRef): Promise<ContainerDetailResult<ContainerInfo>>;
  /** The container's latest log lines, without terminal colour codes. Keep them in memory only. */
  fetchLogs(container: ContainerRef): Promise<ContainerDetailResult<ContainerLogs>>;
  loadHistory(
    container: ContainerRef,
    range: ContainerHistoryRange,
  ): Promise<ContainerDetailResult<ContainerHistory>>;
}

export interface ContainersDeps {
  core: Pick<HubCore, 'attach' | 'request' | 'getState' | 'subscribe'>;
  storage: KeyValueStore;
  now(): number;
}

/** Waits this long after a system changed, so changes of several systems share one request. */
export const REFRESH_DELAY_MS = 1_500;
export const CACHE_WRITE_INTERVAL_MS = 5_000;
/** How long the feed is kept after the last screen let go, so a handover to the next keeps it. */
export const RELEASE_DELAY_MS = 300;
/**
 * At most this many containers are saved per hub: about 700 KB of JSON, which still reads in
 * well under the cold start budget. A bigger hub saves the containers that matter most (see
 * savedOrder) and says how many it left out.
 */
export const MAX_SAVED_CONTAINERS = 2_000;
const SYSTEMS_PER_REQUEST = 25;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

const MINUTE = 60_000;
const HISTORY: Record<ContainerHistoryRange, { type: string; span: number }> = {
  '1h': { type: '1m', span: 60 * MINUTE },
  '12h': { type: '10m', span: 12 * 60 * MINUTE },
  '24h': { type: '20m', span: 24 * 60 * MINUTE },
  '1w': { type: '120m', span: 7 * 24 * 60 * MINUTE },
  '30d': { type: '480m', span: 30 * 24 * 60 * MINUTE },
};

/** Under the hub's prefix, so clearing a removed hub's data removes it too. */
export const containersKey = (hubId: string) => `hub.${hubId}.containers.v1`;

interface SavedContainers {
  savedAt: number;
  containers: Container[];
  /** How many containers there were; more than saved when the cap left some out. */
  total?: number;
}

/** Which containers to keep when not all fit: trouble first, then the most recently seen. */
function savedOrder(a: Container, b: Container): number {
  const rank = (c: Container) => (c.health === 'unhealthy' ? 0 : c.state === 'running' ? 2 : 1);
  return rank(a) - rank(b) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id);
}

const emptyState = (): ContainersState => ({
  hubId: null,
  containers: {},
  loaded: false,
  dataTime: null,
  problem: null,
  savedTotal: null,
});

export type ContainersStore = ReturnType<typeof createContainersStore>;

export function createContainersStore(initial: ContainersState = emptyState()) {
  return createStore<ContainersState>()(() => initial);
}

/** React hooks over the containers store, shared by the real module and its test double. */
export function createContainersHooks(
  store: ContainersStore,
  acquire: () => () => void,
): Pick<Containers, 'useLive' | 'useAll' | 'useContainer' | 'useStatus'> {
  return {
    useLive(active = true) {
      useEffect(() => (active ? acquire() : undefined), [active]);
    },
    useAll: () => useStore(store, (s) => s.containers),
    useContainer: (id) => useStore(store, (s) => s.containers[id]),
    useStatus: () =>
      useStore(
        store,
        useShallow((s): ContainersStatus => ({
          loaded: s.loaded,
          dataTime: s.dataTime,
          problem: s.problem,
          savedTotal: s.savedTotal,
        })),
      ),
  };
}

function sameContainer(a: Container, b: Container): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function detailProblem(result: {
  problem: ActionProblem;
  status?: number;
}): ContainerDetailProblem {
  // Without CONTAINER_DETAILS the routes do not exist and the hub answers with its web page.
  // A proxy can answer the same way, so this only says the details are not available.
  if (result.problem === 'unreachable' && result.status === 404) return 'detailsUnavailable';
  if (result.status !== undefined && result.status >= 500) return 'agentFailed';
  return result.problem;
}

export function createContainers(
  deps: ContainersDeps,
): Containers & { dispose(): void; getState(): ContainersState } {
  const { core, storage, now } = deps;
  const store = createContainersStore();
  let consumers = 0;
  let detachFeed: (() => void) | null = null;
  let prevSystems = core.getState().systems;
  let prevActive = core.getState().activeHubId;
  let prevConnection = core.getState().connection;
  const pendingSystems = new Set<string>();
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let cacheTimer: ReturnType<typeof setTimeout> | null = null;
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  /**
   * Every list request gets a number when it starts. An answer only replaces containers that
   * no newer answer has replaced already, so overlapping loads never go back in time.
   */
  let requestSeq = 0;
  /** The newest full answer applied. */
  let fullSeq = 0;
  /** Newer answers for single systems than `fullSeq`. */
  const systemSeq = new Map<string, number>();
  /** Bumped when the hub changes; answers for an earlier hub are dropped. */
  let epoch = 0;

  const hubExists = (hubId: string) => core.getState().hubs.some((h) => h.id === hubId);

  const readSaved = (hubId: string): SavedContainers | null => {
    const text = storage.getString(containersKey(hubId));
    if (text === undefined) return null;
    try {
      const saved = JSON.parse(text) as Partial<SavedContainers>;
      if (typeof saved.savedAt !== 'number' || !Array.isArray(saved.containers)) return null;
      return {
        savedAt: saved.savedAt,
        containers: saved.containers.filter(isContainer),
        total: typeof saved.total === 'number' ? saved.total : undefined,
      };
    } catch {
      return null;
    }
  };

  const writeSaved = () => {
    if (cacheTimer) clearTimeout(cacheTimer);
    cacheTimer = null;
    const { hubId, containers, dataTime } = store.getState();
    if (!dirty || !hubId || !hubExists(hubId)) return;
    dirty = false;
    let list = Object.values(containers);
    const total = list.length;
    if (total > MAX_SAVED_CONTAINERS) list = list.sort(savedOrder).slice(0, MAX_SAVED_CONTAINERS);
    const saved: SavedContainers = { savedAt: dataTime ?? now(), containers: list, total };
    storage.set(containersKey(hubId), JSON.stringify(saved));
  };

  const markDirty = () => {
    dirty = true;
    cacheTimer ??= setTimeout(writeSaved, CACHE_WRITE_INTERVAL_MS);
  };

  const cancelRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
    pendingSystems.clear();
  };

  /** Shows the saved containers of a hub, or nothing. Saves the previous hub's first. */
  const showHub = (hubId: string | null) => {
    if (store.getState().hubId === hubId) return;
    writeSaved();
    dirty = false;
    cancelRefresh();
    epoch++;
    fullSeq = 0;
    systemSeq.clear();
    const saved = hubId ? readSaved(hubId) : null;
    const containers: Record<string, Container> = {};
    for (const c of saved?.containers ?? []) containers[c.id] = c;
    const count = Object.keys(containers).length;
    store.setState(
      {
        ...emptyState(),
        hubId,
        containers,
        dataTime: saved?.savedAt ?? null,
        savedTotal: saved?.total !== undefined && saved.total > count ? saved.total : null,
      },
      true,
    );
  };

  /**
   * Replaces the containers of every system (`all`) or of the given systems with the answer to
   * request `seq`, except for systems a newer answer already replaced.
   */
  const apply = (list: readonly Container[], scope: 'all' | ReadonlySet<string>, seq: number) => {
    if (seq < fullSeq) return;
    const newer = (systemId: string) => (systemSeq.get(systemId) ?? 0) > seq;
    const replaces = (systemId: string) =>
      (scope === 'all' || scope.has(systemId)) && !newer(systemId);
    const prev = store.getState().containers;
    const next: Record<string, Container> = {};
    for (const c of Object.values(prev)) if (!replaces(c.systemId)) next[c.id] = c;
    for (const c of dropStale(list)) {
      if (!replaces(c.systemId)) continue;
      const old = prev[c.id];
      next[c.id] = old && sameContainer(old, c) ? old : c;
    }
    if (scope === 'all') {
      fullSeq = seq;
      for (const [systemId, at] of systemSeq) if (at <= seq) systemSeq.delete(systemId);
    } else {
      for (const systemId of scope) if (!newer(systemId)) systemSeq.set(systemId, seq);
    }
    const prevIds = Object.keys(prev);
    const changed =
      prevIds.length !== Object.keys(next).length || prevIds.some((id) => prev[id] !== next[id]);
    store.setState({
      containers: changed ? next : prev,
      loaded: true,
      dataTime: now(),
      problem: null,
      savedTotal: null,
    });
    if (changed) markDirty();
  };

  const removeSystems = (systemIds: ReadonlySet<string>) => {
    const prev = store.getState().containers;
    const next: Record<string, Container> = {};
    let changed = false;
    for (const c of Object.values(prev)) {
      if (systemIds.has(c.systemId)) changed = true;
      else next[c.id] = c;
    }
    if (!changed) return;
    store.setState({ containers: next });
    markDirty();
  };

  const fetchList = async (
    ctx: Pick<FeedContext, 'request'>,
    filter?: string,
  ): Promise<RequestResult<Container[]>> => {
    // A stable order, so paging cannot skip or repeat containers on hubs with more than a page.
    const result = await listAll<unknown>(ctx, 'containers', {
      fields: CONTAINER_FIELDS,
      sort: 'id',
      filter,
    });
    if (!result.ok) return result;
    return { ok: true, data: result.data.filter(isContainerRecord).map(toContainer) };
  };

  const feed: Feed = {
    name: 'containers',
    async load(ctx) {
      showHub(ctx.hubId);
      const seq = ++requestSeq;
      const at = epoch;
      const result = await fetchList(ctx);
      if (!ctx.isCurrent() || epoch !== at) {
        return { ok: false, problem: 'cancelled' };
      }
      if (!result.ok) {
        // A failure of a request that a newer answer overtook says nothing about the data shown.
        if (result.problem !== 'cancelled' && seq >= fullSeq) {
          store.setState({ problem: result.problem });
        }
        return result;
      }
      apply(result.data, 'all', seq);
      return { ok: true };
    },
  };

  const refreshSystems = async () => {
    refreshTimer = null;
    const ids = [...pendingSystems].filter((id) => SAFE_ID.test(id));
    pendingSystems.clear();
    const { hubId, loaded } = store.getState();
    if (!hubId || !loaded || consumers === 0) return;
    const at = epoch;
    for (let i = 0; i < ids.length; i += SYSTEMS_PER_REQUEST) {
      const chunk = ids.slice(i, i + SYSTEMS_PER_REQUEST);
      const filter = chunk.map((id) => `system='${id}'`).join(' || ');
      const seq = ++requestSeq;
      const result = await fetchList({ request: core.request }, filter);
      if (epoch !== at) return;
      // A failure is left alone: the next change or reconnect loads again.
      if (!result.ok) return;
      apply(result.data, new Set(chunk), seq);
    }
  };

  const unsubscribe = core.subscribe((state) => {
    const mine = store.getState().hubId;
    if (mine && !hubExists(mine)) {
      // Removed: its saved data is already gone, so write nothing more.
      dirty = false;
      showHub(null);
    }
    const target =
      consumers > 0
        ? state.activeHubId
        : store.getState().hubId === state.activeHubId
          ? mine
          : null;
    if (target !== store.getState().hubId) showHub(target);

    if (state.connection === 'background' && prevConnection !== 'background') writeSaved();
    prevConnection = state.connection;

    if (
      consumers > 0 &&
      state.activeHubId === prevActive &&
      state.activeHubId === store.getState().hubId &&
      state.systems !== prevSystems
    ) {
      const gone = new Set<string>();
      for (const id of Object.keys(prevSystems)) {
        const next = state.systems[id];
        if (!next) gone.add(id);
        else if (next !== prevSystems[id]) pendingSystems.add(id);
      }
      if (gone.size > 0 && Object.keys(state.systems).length > 0) removeSystems(gone);
      if (pendingSystems.size > 0) refreshTimer ??= setTimeout(refreshSystems, REFRESH_DELAY_MS);
    }
    prevSystems = state.systems;
    prevActive = state.activeHubId;
  });

  const letGo = () => {
    releaseTimer = null;
    if (consumers > 0 || !detachFeed) return;
    detachFeed();
    detachFeed = null;
    cancelRefresh();
    writeSaved();
    // No longer live: the next screen shows the data as saved until it reloads.
    store.setState({ loaded: false });
  };

  const acquire = () => {
    consumers++;
    if (releaseTimer) {
      // Another screen took over before the feed was let go: keep it, so nothing reloads.
      clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    if (!detachFeed) {
      const state = core.getState();
      showHub(state.activeHubId);
      prevSystems = state.systems;
      prevActive = state.activeHubId;
      detachFeed = core.attach(feed);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      consumers--;
      if (consumers > 0) return;
      // Going from the list to a container, the list lets go just before the detail takes hold.
      // Waiting a moment keeps the feed across that handover.
      releaseTimer ??= setTimeout(letGo, RELEASE_DELAY_MS);
    };
  };

  const fetchDetail = async (
    kind: 'info' | 'logs',
    ref: ContainerRef,
  ): Promise<ContainerDetailResult<string>> => {
    const result = await core.request<Record<string, unknown> | null>({
      path: `/api/beszel/containers/${kind}`,
      query: { system: ref.systemId, container: ref.id },
    });
    if (!result.ok) return { ok: false, problem: detailProblem(result) };
    const value = result.data?.[kind];
    return typeof value === 'string'
      ? { ok: true, data: value }
      : { ok: false, problem: 'unexpected' };
  };

  return {
    ...createContainersHooks(store, acquire),

    async refresh() {
      const hubId = store.getState().hubId ?? core.getState().activeHubId;
      if (!hubId) return;
      showHub(hubId);
      const seq = ++requestSeq;
      const at = epoch;
      const result = await fetchList({ request: core.request });
      if (epoch !== at) return;
      if (!result.ok) {
        // A failure of a request that a newer answer overtook says nothing about the data shown.
        if (result.problem !== 'cancelled' && seq >= fullSeq) {
          store.setState({ problem: result.problem });
        }
        return;
      }
      apply(result.data, 'all', seq);
    },

    async fetchInfo(ref) {
      const result = await fetchDetail('info', ref);
      if (!result.ok) return result;
      const info = parseContainerInfo(result.data);
      return info ? { ok: true, data: info } : { ok: false, problem: 'unexpected' };
    },

    async fetchLogs(ref) {
      const result = await fetchDetail('logs', ref);
      return result.ok ? { ok: true, data: cleanLogs(result.data) } : result;
    },

    async loadHistory(ref, range) {
      if (!SAFE_ID.test(ref.systemId)) return { ok: false, problem: 'unexpected' };
      const loadedAt = now();
      const { type, span } = HISTORY[range];
      const result = await listAll<ContainerStatsRecord>(
        { request: core.request },
        'container_stats',
        {
          fields: 'created,stats',
          sort: 'created',
          filter: `system='${ref.systemId}' && type='${type}' && created > '${pocketBaseDate(loadedAt - span)}'`,
        },
      );
      if (!result.ok) return result;
      return { ok: true, data: toHistory(result.data, ref.name, loadedAt) };
    },

    getState: () => store.getState(),

    dispose() {
      unsubscribe();
      detachFeed?.();
      cancelRefresh();
      if (cacheTimer) clearTimeout(cacheTimer);
      if (releaseTimer) clearTimeout(releaseTimer);
      releaseTimer = null;
    },
  };
}
