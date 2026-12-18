/**
 * Every network monitor of the active hub, kept live only while a screen needs it.
 *
 * Like the web dashboard, this loads all monitors once and then follows `network_monitors/*`.
 * The hub only saves results in a way that sends live events while someone subscribes, so the
 * subscription is held just while a screen shows monitors. Only monitors whose values changed
 * get a new object, so one changed monitor re-renders one row.
 *
 * The last monitors are saved per hub, under the hub's storage prefix, so removing the hub
 * clears them. Saved targets drop any password or query (see savedTarget). History is loaded
 * on demand and kept in memory by the screen that shows it.
 */
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { createStore } from 'zustand/vanilla';

import type { HubCore } from './hub';
import {
  MONITOR_FIELDS,
  MONITOR_STATS_FIELDS,
  isMonitor,
  isMonitorRecord,
  savedTarget,
  toHistory,
  toMonitor,
  type MonitorStatsRecord,
} from './monitors-records';
import type {
  MonitorHistory,
  MonitorHistoryRange,
  MonitorRef,
  MonitorResult,
  MonitorsStatus,
  NetworkMonitor,
} from './monitors-types';
import { listAll, type Feed, type RecordEvent } from './session';
import type { KeyValueStore } from './storage';

export interface MonitorsState extends MonitorsStatus {
  /** The hub whose monitors are held, or null. */
  hubId: string | null;
  monitors: Readonly<Record<string, NetworkMonitor>>;
}

export interface Monitors {
  /**
   * Keeps monitors live while the calling component is mounted and `active` is true. Pass
   * whether the screen is focused: tabs stay mounted after you leave them.
   */
  useLive(active?: boolean): void;
  /** Every monitor by id. */
  useAll(): Readonly<Record<string, NetworkMonitor>>;
  /** The monitors of one system, in no particular order. */
  useForSystem(systemId: string): readonly NetworkMonitor[];
  useMonitor(id: string): NetworkMonitor | undefined;
  useStatus(): MonitorsStatus;
  /** Loads every monitor again now. */
  refresh(): Promise<void>;
  /** One monitor's response times and packet loss over a time range. */
  loadHistory(
    monitor: MonitorRef,
    range: MonitorHistoryRange,
  ): Promise<MonitorResult<MonitorHistory>>;
}

export interface MonitorsDeps {
  core: Pick<HubCore, 'attach' | 'request' | 'getState' | 'subscribe'>;
  storage: KeyValueStore;
  now(): number;
}

export const CACHE_WRITE_INTERVAL_MS = 5_000;
/** How long the feed is kept after the last screen let go, so a handover to the next keeps it. */
export const RELEASE_DELAY_MS = 300;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const MAX_EARLY_EVENTS = 1_000;

const MINUTE = 60_000;
const HISTORY: Record<MonitorHistoryRange, { type: string; span: number }> = {
  '1h': { type: '1m', span: 60 * MINUTE },
  '12h': { type: '10m', span: 12 * 60 * MINUTE },
  '24h': { type: '20m', span: 24 * 60 * MINUTE },
  '1w': { type: '120m', span: 7 * 24 * 60 * MINUTE },
  '30d': { type: '480m', span: 30 * 24 * 60 * MINUTE },
};

/** Under the hub's prefix, so clearing a removed hub's data removes it too. */
export const monitorsKey = (hubId: string) => `hub.${hubId}.monitors.v1`;

interface SavedMonitors {
  savedAt: number;
  monitors: NetworkMonitor[];
}

const emptyState = (): MonitorsState => ({
  hubId: null,
  monitors: {},
  loaded: false,
  dataTime: null,
  problem: null,
});

export type MonitorsStore = ReturnType<typeof createMonitorsStore>;

export function createMonitorsStore(initial: MonitorsState = emptyState()) {
  return createStore<MonitorsState>()(() => initial);
}

/** React hooks over the monitors store, shared by the real module and its test double. */
export function createMonitorsHooks(
  store: MonitorsStore,
  acquire: () => () => void,
): Pick<Monitors, 'useLive' | 'useAll' | 'useForSystem' | 'useMonitor' | 'useStatus'> {
  return {
    useLive(active = true) {
      useEffect(() => (active ? acquire() : undefined), [active]);
    },
    useAll: () => useStore(store, (s) => s.monitors),
    useForSystem: (systemId) =>
      useStore(
        store,
        useShallow((s) => Object.values(s.monitors).filter((m) => m.systemId === systemId)),
      ),
    useMonitor: (id) => useStore(store, (s) => s.monitors[id]),
    useStatus: () =>
      useStore(
        store,
        useShallow((s): MonitorsStatus => ({
          loaded: s.loaded,
          dataTime: s.dataTime,
          problem: s.problem,
        })),
      ),
  };
}

function sameMonitor(a: NetworkMonitor, b: NetworkMonitor): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createMonitors(
  deps: MonitorsDeps,
): Monitors & { dispose(): void; getState(): MonitorsState } {
  const { core, storage, now } = deps;
  const store = createMonitorsStore();
  let consumers = 0;
  let detachFeed: (() => void) | null = null;
  let cacheTimer: ReturnType<typeof setTimeout> | null = null;
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  let prevConnection = core.getState().connection;
  let dirty = false;
  /** Bumped when the hub changes; answers for an earlier hub are dropped. */
  let epoch = 0;
  /**
   * Every full load and every event gets a number when it starts or arrives. A full answer is
   * dropped when something newer was applied after it was asked for, so data never goes back.
   */
  let seq = 0;
  let appliedSeq = 0;
  /** Events that arrived before the first full answer, applied after it. */
  let early: { seq: number; event: RecordEvent }[] = [];

  const hubExists = (hubId: string) => core.getState().hubs.some((h) => h.id === hubId);

  const readSaved = (hubId: string): SavedMonitors | null => {
    const text = storage.getString(monitorsKey(hubId));
    if (text === undefined) return null;
    try {
      const saved = JSON.parse(text) as Partial<SavedMonitors>;
      if (typeof saved.savedAt !== 'number' || !Array.isArray(saved.monitors)) return null;
      return { savedAt: saved.savedAt, monitors: saved.monitors.filter(isMonitor) };
    } catch {
      return null;
    }
  };

  const writeSaved = () => {
    if (cacheTimer) clearTimeout(cacheTimer);
    cacheTimer = null;
    const { hubId, monitors, dataTime } = store.getState();
    if (!dirty || !hubId || !hubExists(hubId)) return;
    dirty = false;
    const saved: SavedMonitors = {
      savedAt: dataTime ?? now(),
      monitors: Object.values(monitors).map((m) => ({ ...m, target: savedTarget(m.target) })),
    };
    storage.set(monitorsKey(hubId), JSON.stringify(saved));
  };

  const markDirty = () => {
    dirty = true;
    cacheTimer ??= setTimeout(writeSaved, CACHE_WRITE_INTERVAL_MS);
  };

  /** Shows the saved monitors of a hub, or nothing. Saves the previous hub's first. */
  const showHub = (hubId: string | null) => {
    if (store.getState().hubId === hubId) return;
    writeSaved();
    dirty = false;
    epoch++;
    appliedSeq = 0;
    early = [];
    const saved = hubId ? readSaved(hubId) : null;
    const monitors: Record<string, NetworkMonitor> = {};
    for (const m of saved?.monitors ?? []) monitors[m.id] = m;
    store.setState({ ...emptyState(), hubId, monitors, dataTime: saved?.savedAt ?? null }, true);
  };

  /** Replaces every monitor with the answer to the full load started as `started`. */
  const applyAll = (list: readonly NetworkMonitor[], started: number) => {
    if (started < appliedSeq) return;
    appliedSeq = started;
    const prev = store.getState().monitors;
    const next: Record<string, NetworkMonitor> = {};
    for (const m of list) {
      const old = prev[m.id];
      next[m.id] = old && sameMonitor(old, m) ? old : m;
    }
    const prevIds = Object.keys(prev);
    const changed = prevIds.length !== list.length || prevIds.some((id) => prev[id] !== next[id]);
    store.setState({
      monitors: changed ? next : prev,
      loaded: true,
      dataTime: now(),
      problem: null,
    });
    if (changed) markDirty();
    // Events that arrived while this load ran are newer than its answer.
    const pending = early.filter((e) => e.seq > started);
    early = [];
    for (const e of pending) applyEvent(e.event, e.seq);
  };

  const onEvent = (event: RecordEvent) => {
    if (!isMonitorRecord(event.record)) return;
    const at = ++seq;
    if (!store.getState().loaded) {
      early.push({ seq: at, event });
      // A full answer replaces everything anyway; keep the buffer from growing without end.
      if (early.length > MAX_EARLY_EVENTS) early.shift();
      return;
    }
    applyEvent(event, at);
  };

  const applyEvent = ({ action, record }: RecordEvent, at: number) => {
    if (!isMonitorRecord(record)) return;
    appliedSeq = Math.max(appliedSeq, at);
    const prev = store.getState().monitors;
    const next = { ...prev };
    if (action === 'delete') {
      if (!prev[record.id]) return;
      delete next[record.id];
    } else {
      const monitor = toMonitor(record);
      const old = prev[record.id];
      if (old && sameMonitor(old, monitor)) return;
      next[record.id] = monitor;
    }
    store.setState({ monitors: next, dataTime: now() });
    markDirty();
  };

  const fetchList = (ctx: Pick<HubCore, 'request'>) =>
    // A stable order, so paging cannot skip or repeat monitors on hubs with more than a page.
    listAll<unknown>(ctx, 'network_monitors', { fields: MONITOR_FIELDS, sort: 'id' });

  const feed: Feed = {
    name: 'networkMonitors',
    async load(ctx) {
      showHub(ctx.hubId);
      const at = epoch;
      const started = ++seq;
      const result = await fetchList(ctx);
      if (!ctx.isCurrent() || epoch !== at) return { ok: false, problem: 'cancelled' };
      if (!result.ok) {
        if (result.problem !== 'cancelled') store.setState({ problem: result.problem });
        return result;
      }
      applyAll(result.data.filter(isMonitorRecord).map(toMonitor), started);
      return { ok: true };
    },
    topics: [{ topic: 'network_monitors/*', query: { fields: MONITOR_FIELDS }, onEvent }],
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
          ? store.getState().hubId
          : null;
    if (target !== store.getState().hubId) showHub(target);
    if (state.connection === 'background' && prevConnection !== 'background') writeSaved();
    prevConnection = state.connection;
  });

  const letGo = () => {
    releaseTimer = null;
    if (consumers > 0 || !detachFeed) return;
    detachFeed();
    detachFeed = null;
    writeSaved();
    // No longer live: the next screen shows the data as saved until it reloads.
    store.setState({ loaded: false });
    early = [];
  };

  const acquire = () => {
    consumers++;
    if (releaseTimer) {
      // Another screen took over before the feed was let go: keep it, so nothing reloads.
      clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    if (!detachFeed) {
      showHub(core.getState().activeHubId);
      detachFeed = core.attach(feed);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      consumers--;
      if (consumers > 0) return;
      releaseTimer ??= setTimeout(letGo, RELEASE_DELAY_MS);
    };
  };

  return {
    ...createMonitorsHooks(store, acquire),

    async refresh() {
      const hubId = store.getState().hubId ?? core.getState().activeHubId;
      if (!hubId) return;
      showHub(hubId);
      const at = epoch;
      const started = ++seq;
      const result = await fetchList({ request: core.request });
      if (epoch !== at) return;
      if (!result.ok) {
        if (result.problem !== 'cancelled') store.setState({ problem: result.problem });
        return;
      }
      applyAll(result.data.filter(isMonitorRecord).map(toMonitor), started);
    },

    async loadHistory(ref, range) {
      if (!SAFE_ID.test(ref.id)) return { ok: false, problem: 'unexpected' };
      const loadedAt = now();
      const { type, span } = HISTORY[range];
      // `created` is a number in ms here, unlike other collections.
      const result = await listAll<MonitorStatsRecord>(
        { request: core.request },
        'network_monitor_stats',
        {
          fields: MONITOR_STATS_FIELDS,
          sort: 'created',
          filter: `monitor='${ref.id}' && type='${type}' && created > ${loadedAt - span}`,
        },
      );
      if (!result.ok) return result;
      return { ok: true, data: toHistory(result.data, loadedAt) };
    },

    getState: () => store.getState(),

    dispose() {
      unsubscribe();
      detachFeed?.();
      if (cacheTimer) clearTimeout(cacheTimer);
      if (releaseTimer) clearTimeout(releaseTimer);
      releaseTimer = null;
    },
  };
}
