/**
 * Chart history of one system for one time range, kept current while a screen shows it.
 *
 * - 1 hour and longer: loads the range's record type from `system_stats` and
 *   `container_stats`, only the records newer than those already known, and again after a
 *   reconnect (as a session feed) and whenever the system reports and a new record is due.
 *   Saved per hub, system and range in the key-value store, so a second visit shows the last
 *   known charts at once; at most CACHE_ENTRIES ranges per hub, cleared with the hub.
 * - 1 minute: live only. Subscribes to `rt_metrics` while shown and the system is up, and
 *   unsubscribes the moment it is not, because the hub polls the agent every second meanwhile.
 *   Not saved: a minute later it would be outside the range anyway.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import type { HubCore } from './hub';
import {
  HISTORY_FIELDS,
  RANGE_SPECS,
  formatHubTime,
  mapContainerRecords,
  mapStatsRecords,
  mergePoints,
  toContainerPoint,
  toStatsPoint,
  type ContainerPoint,
  type HistoryRange,
  type HistoryRecord,
  type StatsPoint,
} from './history-records';
import {
  listAll,
  type Feed,
  type LoadResult,
  type RequestResult,
  type SessionRequest,
} from './session';
import type { HubState } from './store';
import type { ActionProblem, System } from './types';

/**
 * - `loading`: nothing known yet
 * - `saved`: data from an earlier visit, not yet confirmed by the hub in this session
 * - `ready`: loaded from the hub, or live
 * - `failed`: the hub refused the history; `problem` says why
 */
export type HistoryStatus = 'loading' | 'saved' | 'ready' | 'failed';

export interface SystemHistory {
  range: HistoryRange;
  status: HistoryStatus;
  /** Ascending by time, within the range. */
  stats: readonly StatsPoint[];
  /** Ascending by time, within the range. Empty for systems without containers. */
  containers: readonly ContainerPoint[];
  /** When the hub last confirmed this data, in ms since the epoch. */
  confirmedAt: number | null;
  problem: ActionProblem | null;
}

export interface HistoryWatch {
  current(): SystemHistory;
  /** Inactive watches keep their data but hold no subscription, as for a hidden screen. */
  setActive(active: boolean): void;
  stop(): void;
}

export interface WatchOptions {
  /** Default true. */
  active?: boolean;
}

export interface History {
  /** Keeps the history current until `stop`; `onChange` runs after every change. */
  watch(
    systemId: string,
    range: HistoryRange,
    onChange: () => void,
    options?: WatchOptions,
  ): HistoryWatch;
  /** The history as known now, including saved data, without keeping it current. */
  peek(systemId: string, range: HistoryRange): SystemHistory;
  /** The history of a system on the active hub; current while mounted and `active`. */
  useSystemHistory(systemId: string, range: HistoryRange, options?: WatchOptions): SystemHistory;
  /** Drops every history and its timers and stops following the hub; watches go quiet. */
  dispose(): void;
}

export interface HistoryDeps {
  /** Its `storage` holds the saved history, so that `clearHubData` reaches it. */
  core: Pick<HubCore, 'attach' | 'request' | 'getState' | 'subscribe' | 'storage'>;
  now(): number;
}

/** Saved ranges per hub; the least recently shown go first. */
export const CACHE_ENTRIES = 12;
/** How long a history nobody watches stays in memory, for going back and forth. */
export const KEEP_UNWATCHED_MS = 30_000;

const cacheKey = (hubId: string, systemId: string, range: HistoryRange) =>
  `hub.${hubId}.history.${systemId}.${range}.v1`;
const indexKey = (hubId: string) => `hub.${hubId}.history.index.v1`;

interface Saved {
  savedAt: number;
  stats: StatsPoint[];
  containers: ContainerPoint[];
}

interface Watcher {
  systemId: string;
  range: HistoryRange;
  active: boolean;
  onChange: () => void;
  entry: Entry | null;
}

interface Entry {
  key: string;
  hubId: string;
  systemId: string;
  range: HistoryRange;
  snapshot: SystemHistory;
  watchers: Set<Watcher>;
  detachFeed: (() => void) | null;
  refreshing: boolean;
  /** The system as last seen, to notice when it reports. */
  lastSystem: System | undefined;
  dropTimer: ReturnType<typeof setTimeout> | null;
  dropped: boolean;
}

const empties = new Map<HistoryRange, SystemHistory>();

/** The history of a range with nothing known. One object per range, for stable snapshots. */
export function emptyHistory(range: HistoryRange): SystemHistory {
  let empty = empties.get(range);
  if (!empty) {
    empty = {
      range,
      status: 'loading',
      stats: [],
      containers: [],
      confirmedAt: null,
      problem: null,
    };
    empties.set(range, empty);
  }
  return empty;
}

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export function createHistory(deps: HistoryDeps): History {
  const { core } = deps;
  const { storage } = core;
  const entries = new Map<string, Entry>();
  const watchers = new Set<Watcher>();
  let unsubscribeCore: (() => void) | null = null;
  let lastActiveHubId: string | null = null;
  let lastHubIds = '';

  // --- Saved data ---

  function readSaved(hubId: string, systemId: string, range: HistoryRange): Saved | null {
    if (range === '1m') return null;
    const text = storage.getString(cacheKey(hubId, systemId, range));
    if (text === undefined) return null;
    try {
      const saved = JSON.parse(text) as Partial<Saved>;
      if (typeof saved.savedAt !== 'number' || !Array.isArray(saved.stats)) return null;
      return {
        savedAt: saved.savedAt,
        stats: saved.stats,
        containers: Array.isArray(saved.containers) ? saved.containers : [],
      };
    } catch {
      return null;
    }
  }

  function writeSaved(entry: Entry): void {
    if (entry.range === '1m' || entry.dropped) return;
    // A hub removed meanwhile must not get its data back.
    if (!core.getState().hubs.some((h) => h.id === entry.hubId)) return;
    const { stats, containers, confirmedAt } = entry.snapshot;
    const saved: Saved = {
      savedAt: confirmedAt ?? deps.now(),
      stats: [...stats],
      containers: [...containers],
    };
    storage.set(cacheKey(entry.hubId, entry.systemId, entry.range), JSON.stringify(saved));
    const id = `${entry.systemId}|${entry.range}`;
    let index: string[] = [];
    try {
      const parsed = JSON.parse(storage.getString(indexKey(entry.hubId)) ?? '[]') as unknown;
      if (Array.isArray(parsed)) index = parsed.filter((v): v is string => typeof v === 'string');
    } catch {
      index = [];
    }
    index = [id, ...index.filter((v) => v !== id)];
    for (const old of index.splice(CACHE_ENTRIES)) {
      const [systemId, range] = old.split('|') as [string, HistoryRange];
      storage.remove(cacheKey(entry.hubId, systemId, range));
    }
    storage.set(indexKey(entry.hubId), JSON.stringify(index));
  }

  // --- Entries ---

  function createEntry(hubId: string, systemId: string, range: HistoryRange): Entry {
    const now = deps.now();
    const saved = readSaved(hubId, systemId, range);
    const stats = saved ? mergePoints([], saved.stats, range, now) : [];
    const containers = saved ? mergePoints([], saved.containers, range, now) : [];
    const entry: Entry = {
      key: `${hubId}|${systemId}|${range}`,
      hubId,
      systemId,
      range,
      snapshot:
        stats.length > 0
          ? {
              range,
              status: 'saved',
              stats,
              containers,
              confirmedAt: saved!.savedAt,
              problem: null,
            }
          : { ...emptyHistory(range), confirmedAt: saved?.savedAt ?? null },
      watchers: new Set(),
      detachFeed: null,
      refreshing: false,
      lastSystem: core.getState().systems[systemId],
      dropTimer: null,
      dropped: false,
    };
    entries.set(entry.key, entry);
    return entry;
  }

  function entryFor(systemId: string, range: HistoryRange): Entry | null {
    const hubId = core.getState().activeHubId;
    if (!hubId) return null;
    return entries.get(`${hubId}|${systemId}|${range}`) ?? createEntry(hubId, systemId, range);
  }

  function setSnapshot(entry: Entry, patch: Partial<SystemHistory>): void {
    if (entry.dropped) return;
    entry.snapshot = { ...entry.snapshot, ...patch };
    for (const watcher of entry.watchers) watcher.onChange();
  }

  function scheduleDrop(entry: Entry): void {
    if (entry.dropTimer || entry.watchers.size > 0) return;
    entry.dropTimer = setTimeout(() => {
      entry.dropTimer = null;
      if (entry.watchers.size === 0) drop(entry);
    }, KEEP_UNWATCHED_MS);
  }

  function drop(entry: Entry): void {
    entry.dropped = true;
    entry.detachFeed?.();
    entry.detachFeed = null;
    if (entry.dropTimer) clearTimeout(entry.dropTimer);
    entry.dropTimer = null;
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
  }

  // --- Feeds ---

  function wantsFeed(entry: Entry): boolean {
    if (entry.dropped || entry.hubId !== core.getState().activeHubId) return false;
    if (![...entry.watchers].some((w) => w.active)) return false;
    if (entry.range !== '1m') return true;
    // rt_metrics for a system the hub cannot reach fails the whole subscription request.
    return core.getState().systems[entry.systemId]?.status === 'up';
  }

  function updateFeed(entry: Entry): void {
    const wanted = wantsFeed(entry);
    if (wanted && !entry.detachFeed) {
      entry.detachFeed = core.attach(entry.range === '1m' ? realtimeFeed(entry) : loadFeed(entry));
    } else if (!wanted && entry.detachFeed) {
      entry.detachFeed();
      entry.detachFeed = null;
    }
  }

  function loadFeed(entry: Entry): Feed {
    return {
      name: `history ${entry.systemId} ${entry.range}`,
      load: (ctx) => {
        // Feeds reach every session; this one belongs to one hub.
        if (ctx.hubId !== entry.hubId) return Promise.resolve({ ok: true });
        return load(entry, ctx.request, ctx.isCurrent);
      },
    };
  }

  function realtimeFeed(entry: Entry): Feed {
    return {
      name: `history ${entry.systemId} live`,
      load: () => Promise.resolve({ ok: true }),
      topics: [
        {
          topic: 'rt_metrics',
          query: { system: entry.systemId },
          droppable: true,
          onEvent: (message) => onRealtime(entry, message),
        },
      ],
    };
  }

  function onRealtime(entry: Entry, message: unknown): void {
    if (entry.dropped || !message || typeof message !== 'object') return;
    const { stats, container } = message as { stats?: unknown; container?: unknown };
    const now = deps.now();
    const point = toStatsPoint(now, stats);
    if (!point) return;
    const containerPoint = Array.isArray(container) ? toContainerPoint(now, container) : null;
    const { snapshot } = entry;
    setSnapshot(entry, {
      status: 'ready',
      stats: mergePoints(snapshot.stats, [point], '1m', now),
      containers: containerPoint
        ? mergePoints(snapshot.containers, [containerPoint], '1m', now)
        : mergePoints(snapshot.containers, [], '1m', now),
      confirmedAt: now,
      problem: null,
    });
  }

  type Request = <T>(request: SessionRequest) => Promise<RequestResult<T>>;

  /** Only records newer than those known, and never older than the range. */
  function since(points: readonly { time: number }[], range: HistoryRange, now: number): number {
    const last = points.at(-1)?.time;
    const start = now - RANGE_SPECS[range].span;
    return last === undefined ? start : Math.max(start, last + 1_000);
  }

  function fetchRecords(
    request: Request,
    collection: 'system_stats' | 'container_stats',
    entry: Entry,
    from: number,
  ) {
    const type = RANGE_SPECS[entry.range].type!;
    return listAll<HistoryRecord>({ request }, collection, {
      fields: HISTORY_FIELDS,
      sort: 'created',
      filter: `system="${entry.systemId}" && type="${type}" && created>"${formatHubTime(from)}"`,
    });
  }

  async function load(
    entry: Entry,
    request: Request,
    isCurrent: () => boolean,
  ): Promise<LoadResult> {
    if (!SAFE_ID.test(entry.systemId)) {
      setSnapshot(entry, { status: 'failed', problem: 'notFound' });
      return { ok: true };
    }
    entry.refreshing = true;
    try {
      const now = deps.now();
      const { snapshot } = entry;
      const [stats, containers] = await Promise.all([
        fetchRecords(request, 'system_stats', entry, since(snapshot.stats, entry.range, now)),
        fetchRecords(
          request,
          'container_stats',
          entry,
          since(snapshot.containers, entry.range, now),
        ),
      ]);
      if (!isCurrent() || entry.dropped) return { ok: false, problem: 'cancelled' };
      if (!stats.ok) {
        if (
          stats.problem === 'forbidden' ||
          stats.problem === 'notFound' ||
          stats.problem === 'unexpected'
        ) {
          setSnapshot(entry, {
            status: entry.snapshot.stats.length > 0 ? entry.snapshot.status : 'failed',
            problem: stats.problem,
          });
        }
        return { ok: false, problem: stats.problem };
      }
      // Containers are extra: a refusal there leaves the system charts alone.
      if (
        !containers.ok &&
        (containers.problem === 'unreachable' || containers.problem === 'signInRequired')
      ) {
        return { ok: false, problem: containers.problem };
      }
      const done = deps.now();
      const current = entry.snapshot;
      setSnapshot(entry, {
        status: 'ready',
        stats: mergePoints(current.stats, mapStatsRecords(stats.data), entry.range, done),
        containers: mergePoints(
          current.containers,
          containers.ok ? mapContainerRecords(containers.data) : [],
          entry.range,
          done,
        ),
        confirmedAt: done,
        problem: null,
      });
      writeSaved(entry);
      return { ok: true };
    } finally {
      entry.refreshing = false;
    }
  }

  /** The system reported: load what is new once a record is due. */
  function onSystemReport(entry: Entry, system: System | undefined): void {
    if (entry.range === '1m' || !entry.detachFeed || entry.refreshing) return;
    if (system?.status !== 'up' || entry.snapshot.status === 'loading') return;
    // A range the hub refused is retried by the session on its own schedule.
    if (entry.snapshot.problem !== null) return;
    const last = entry.snapshot.stats.at(-1)?.time;
    if (last !== undefined && deps.now() - last < RANGE_SPECS[entry.range].interval) return;
    const isCurrent = () => !entry.dropped && entry.detachFeed !== null;
    void load(entry, (req) => core.request(req), isCurrent);
  }

  // --- Following the hub ---

  function onCoreChange(state: HubState): void {
    const hubIds = state.hubs.map((h) => h.id).join(',');
    if (hubIds !== lastHubIds) {
      lastHubIds = hubIds;
      for (const entry of [...entries.values()]) {
        if (state.hubs.some((h) => h.id === entry.hubId)) continue;
        // A removed hub: forget its history, saved data included (clearHubData did that).
        drop(entry);
        for (const watcher of entry.watchers) {
          watcher.entry = null;
          watcher.onChange();
        }
        entry.watchers.clear();
      }
    }
    if (state.activeHubId !== lastActiveHubId) {
      lastActiveHubId = state.activeHubId;
      for (const watcher of watchers) {
        release(watcher);
        acquire(watcher);
        watcher.onChange();
      }
    }
    for (const entry of entries.values()) {
      if (entry.watchers.size === 0 || entry.hubId !== state.activeHubId) continue;
      const system = state.systems[entry.systemId];
      if (system === entry.lastSystem) continue;
      entry.lastSystem = system;
      updateFeed(entry);
      onSystemReport(entry, system);
    }
  }

  function followCore(): void {
    if (unsubscribeCore) return;
    const state = core.getState();
    lastActiveHubId = state.activeHubId;
    lastHubIds = state.hubs.map((h) => h.id).join(',');
    unsubscribeCore = core.subscribe(onCoreChange);
  }

  function acquire(watcher: Watcher): void {
    const entry = entryFor(watcher.systemId, watcher.range);
    watcher.entry = entry;
    if (!entry) return;
    if (entry.dropTimer) clearTimeout(entry.dropTimer);
    entry.dropTimer = null;
    entry.watchers.add(watcher);
    updateFeed(entry);
  }

  function release(watcher: Watcher): void {
    const entry = watcher.entry;
    watcher.entry = null;
    if (!entry) return;
    entry.watchers.delete(watcher);
    updateFeed(entry);
    scheduleDrop(entry);
  }

  const api: History = {
    watch(systemId, range, onChange, options = {}) {
      const watcher: Watcher = {
        systemId,
        range,
        active: options.active ?? true,
        onChange,
        entry: null,
      };
      followCore();
      watchers.add(watcher);
      acquire(watcher);
      return {
        current: () => watcher.entry?.snapshot ?? emptyHistory(range),
        setActive(active) {
          if (watcher.active === active) return;
          watcher.active = active;
          if (watcher.entry) updateFeed(watcher.entry);
        },
        stop() {
          if (!watchers.delete(watcher)) return;
          release(watcher);
        },
      };
    },

    peek(systemId, range) {
      const entry = entryFor(systemId, range);
      if (!entry) return emptyHistory(range);
      scheduleDrop(entry);
      return entry.snapshot;
    },

    useSystemHistory(systemId, range, options = {}) {
      const active = options.active ?? true;
      const activeRef = useRef(active);
      activeRef.current = active;
      const watchRef = useRef<HistoryWatch | null>(null);
      const subscribe = useCallback(
        (onChange: () => void) => {
          const watch = api.watch(systemId, range, onChange, { active: activeRef.current });
          watchRef.current = watch;
          return () => {
            watch.stop();
            if (watchRef.current === watch) watchRef.current = null;
          };
        },
        [systemId, range],
      );
      useEffect(() => {
        watchRef.current?.setActive(active);
      }, [active]);
      return useSyncExternalStore(subscribe, () => api.peek(systemId, range));
    },

    dispose() {
      watchers.clear();
      for (const entry of [...entries.values()]) drop(entry);
      unsubscribeCore?.();
      unsubscribeCore = null;
    },
  };
  return api;
}
