/**
 * Data the hub holds about one system at a time and the app loads on demand, such as its
 * systemd services or pending package updates. Shared by the services and updates modules.
 *
 * - Loads when a screen starts using a system's data, and again when that system's record
 *   says the data changed (`changeKey`) or has grown old (`maxAgeMs`).
 * - After a failure it tries again when the system reports or the hub comes back, waiting
 *   longer after each failure. Problems a retry cannot fix are not retried automatically.
 * - Saved data of systems the loaded hub no longer reports is removed.
 * - The last answer per system is saved under the hub's storage prefix, so removing the hub
 *   clears it, and shown with its age while the hub cannot be reached. Only use this for data
 *   that cannot hold secrets.
 * - Switching hubs forgets what was held for the previous hub.
 */
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

import type { HubCore } from './hub';
import type { HubState } from './store';
import type { RequestResult } from './session';
import type { KeyValueStore } from './storage';
import type { ActionProblem, ConnectionState, System } from './types';

/**
 * Why on-demand data could not be loaded.
 * - `detailsUnavailable`: the route answered as if it does not exist, as on hubs too old to
 *   know it, or behind a proxy that blocks it
 * - `agentFailed`: the hub could not get an answer from the agent, for example because the
 *   system is down
 */
export type DetailProblem = ActionProblem | 'detailsUnavailable' | 'agentFailed';

export type DetailResult<T> = { ok: true; data: T } | { ok: false; problem: DetailProblem };

export interface SystemDataState<T> {
  /** The last answer, from this session or saved. Null before the first answer. */
  data: T | null;
  /** `data` came from the hub in this session, not only from saved data. */
  loaded: boolean;
  /** A load is running. */
  loading: boolean;
  /** When `data` was last confirmed by the hub, in ms since the epoch. */
  dataTime: number | null;
  /** Why the last load failed, if it did. Cleared by the next successful load. */
  problem: DetailProblem | null;
}

export interface SystemData<T> {
  /**
   * The system's data, loaded while `active` is true. Pass whether the screen is focused:
   * screens stay mounted under the ones opened from them.
   */
  useData(systemId: string, active?: boolean): SystemDataState<T>;
  /** Loads the system's data again now. */
  reload(systemId: string): Promise<void>;
}

export interface SystemDataOptions<T> {
  core: Pick<HubCore, 'request' | 'getState' | 'subscribe'>;
  storage: KeyValueStore;
  now(): number;
  /** Names the saved data: `hub.<hubId>.<name>.<systemId>.v<version>`. */
  name: string;
  version: number;
  load(request: HubCore['request'], systemId: string): Promise<DetailResult<T>>;
  /** Checks saved data, which an older app version may have written. */
  isValid(saved: unknown): saved is T;
  /** A value of the system's record that changes when the data does. */
  changeKey(system: System): string;
  /** Data older than this loads again when the system's record changes. */
  maxAgeMs?: number;
}

/** After a failed load, the first automatic retry waits this long; each further one twice as long. */
export const RETRY_BASE_MS = 30_000;
export const RETRY_MAX_MS = 10 * 60_000;

/** Problems that trying again will not fix; only a person asking again (or a new screen) does. */
const PERMANENT: readonly DetailProblem[] = ['forbidden', 'notFound', 'detailsUnavailable'];
const retryable = (problem: DetailProblem) => !PERMANENT.includes(problem);
const isLoaded = (connection: ConnectionState) => connection === 'live' || connection === 'polling';

/** A new screen within this time of the last answer shows that answer without loading. */
export const FRESH_MS = 30_000;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** Maps a failed hub request to a problem, telling a missing route from a missing record. */
export function detailProblem(result: { problem: ActionProblem; status?: number }): DetailProblem {
  // A route the hub does not know is answered with its web page, not JSON.
  if (result.problem === 'unreachable' && result.status === 404) return 'detailsUnavailable';
  if (result.status !== undefined && result.status >= 500) return 'agentFailed';
  return result.problem;
}

/** Turns a request result into a detail result. */
export function toDetailResult<T>(
  result: RequestResult<unknown>,
  parse: (data: unknown) => T | null,
): DetailResult<T> {
  if (!result.ok) return { ok: false, problem: detailProblem(result) };
  const data = parse(result.data);
  return data === null ? { ok: false, problem: 'unexpected' } : { ok: true, data };
}

const empty: SystemDataState<never> = {
  data: null,
  loaded: false,
  loading: false,
  dataTime: null,
  problem: null,
};

interface Held<T> {
  hubId: string | null;
  systems: Readonly<Record<string, SystemDataState<T>>>;
}

interface Saved<T> {
  savedAt: number;
  data: T;
}

export function createSystemData<T>(
  options: SystemDataOptions<T>,
): SystemData<T> & { dispose(): void } {
  const { core, storage, now } = options;
  const store = createStore<Held<T>>()(() => ({ hubId: core.getState().activeHubId, systems: {} }));
  const consumers = new Map<string, number>();
  const lastKey = new Map<string, string>();
  /** Failed loads in a row per system, and when to try again on the system's next report. */
  const failures = new Map<string, { count: number; retryAt: number }>();
  /** Bumped when the hub changes; answers for an earlier hub are dropped. */
  let epoch = 0;

  const key = (hubId: string, systemId: string) =>
    `hub.${hubId}.${options.name}.${systemId}.v${options.version}`;

  const entry = (systemId: string): SystemDataState<T> =>
    store.getState().systems[systemId] ?? empty;

  const patch = (systemId: string, next: Partial<SystemDataState<T>>) =>
    store.setState((s) => ({
      systems: { ...s.systems, [systemId]: { ...(s.systems[systemId] ?? empty), ...next } },
    }));

  const readSaved = (hubId: string, systemId: string): Saved<T> | null => {
    if (!SAFE_ID.test(systemId)) return null;
    const text = storage.getString(key(hubId, systemId));
    if (text === undefined) return null;
    try {
      const saved = JSON.parse(text) as Partial<Saved<T>>;
      if (typeof saved.savedAt !== 'number' || !options.isValid(saved.data)) return null;
      return { savedAt: saved.savedAt, data: saved.data };
    } catch {
      return null;
    }
  };

  /** Puts saved data in the store for a system that has nothing yet. */
  const showSaved = (systemId: string) => {
    const { hubId, systems } = store.getState();
    if (!hubId || systems[systemId]) return;
    const saved = readSaved(hubId, systemId);
    patch(systemId, saved ? { data: saved.data, dataTime: saved.savedAt } : {});
  };

  const load = async (systemId: string) => {
    const { hubId } = store.getState();
    if (!hubId || entry(systemId).loading) return;
    const at = epoch;
    patch(systemId, { loading: true });
    const result = await options.load(core.request, systemId);
    if (epoch !== at) return;
    if (!result.ok) {
      if (result.problem !== 'cancelled') {
        const count = (failures.get(systemId)?.count ?? 0) + 1;
        const wait = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (count - 1));
        failures.set(systemId, { count, retryAt: now() + wait });
      }
      patch(systemId, {
        loading: false,
        problem: result.problem === 'cancelled' ? entry(systemId).problem : result.problem,
      });
      return;
    }
    failures.delete(systemId);
    const dataTime = now();
    patch(systemId, { data: result.data, loaded: true, loading: false, dataTime, problem: null });
    // A hub removed meanwhile has had its saved data cleared: write nothing for it.
    if (SAFE_ID.test(systemId) && core.getState().hubs.some((h) => h.id === hubId)) {
      storage.set(key(hubId, systemId), JSON.stringify({ savedAt: dataTime, data: result.data }));
    }
  };

  /** Clears a system's saved data and what is held for it. */
  const forget = (hubId: string, systemId: string) => {
    storage.remove(key(hubId, systemId));
    lastKey.delete(systemId);
    failures.delete(systemId);
    if (store.getState().systems[systemId]) {
      store.setState((s) => {
        const systems = { ...s.systems };
        delete systems[systemId];
        return { systems };
      });
    }
  };

  /** Removes saved data of systems the loaded hub no longer reports. */
  const forgetRemoved = (hubId: string, systems: HubState['systems']) => {
    const prefix = `hub.${hubId}.${options.name}.`;
    const suffix = `.v${options.version}`;
    for (const stored of storage.getAllKeys()) {
      if (!stored.startsWith(prefix) || !stored.endsWith(suffix)) continue;
      const systemId = stored.slice(prefix.length, stored.length - suffix.length);
      if (!systems[systemId]) forget(hubId, systemId);
    }
  };

  let prevSystems = core.getState().systems;
  let prevSystemIds = core.getState().systemIds;
  let prevLoaded = isLoaded(core.getState().connection);

  const unsubscribe = core.subscribe((state) => {
    const loaded = isLoaded(state.connection);
    const cameBack = loaded && !prevLoaded;
    const systemsChanged = state.systems !== prevSystems;
    const before = prevSystems;
    prevLoaded = loaded;
    prevSystems = state.systems;
    // The id list keeps its identity while no system comes, goes or changes place: unlike
    // `systems`, it does not change with every report, so storage is not scanned each time.
    const idsChanged = state.systemIds !== prevSystemIds;
    prevSystemIds = state.systemIds;

    if (state.activeHubId !== store.getState().hubId) {
      epoch++;
      lastKey.clear();
      failures.clear();
      store.setState({ hubId: state.activeHubId, systems: {} }, true);
      for (const systemId of consumers.keys()) {
        showSaved(systemId);
        void load(systemId);
      }
      return;
    }
    const hubId = state.activeHubId;
    if (!hubId) return;
    // Only a loaded hub can tell that a system is gone; while disconnected its list is old.
    if (loaded && (cameBack || idsChanged) && state.systemIds.length > 0) {
      forgetRemoved(hubId, state.systems);
    }
    if (!cameBack && !systemsChanged) return;

    for (const systemId of consumers.keys()) {
      const system = state.systems[systemId];
      if (!system) continue;
      // Other systems' reports and connection details say nothing about this system's data.
      if (!cameBack && system === before[systemId]) continue;
      const changeKey = options.changeKey(system);
      const changed = lastKey.has(systemId) && lastKey.get(systemId) !== changeKey;
      lastKey.set(systemId, changeKey);
      const current = entry(systemId);
      if (current.loading) continue;
      if (current.problem !== null) {
        if (!retryable(current.problem)) continue;
        const failed = failures.get(systemId);
        // Coming back resets the wait; otherwise wait longer after each failure.
        if (!cameBack && failed && now() < failed.retryAt) continue;
        void load(systemId);
        continue;
      }
      const old =
        options.maxAgeMs !== undefined &&
        (current.dataTime === null || now() - current.dataTime > options.maxAgeMs);
      if (changed || old) void load(systemId);
    }
  });

  const acquire = (systemId: string) => {
    consumers.set(systemId, (consumers.get(systemId) ?? 0) + 1);
    const system = core.getState().systems[systemId];
    if (system) lastKey.set(systemId, options.changeKey(system));
    showSaved(systemId);
    const current = entry(systemId);
    const recent =
      current.loaded && current.dataTime !== null && now() - current.dataTime < FRESH_MS;
    if (!recent) void load(systemId);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (consumers.get(systemId) ?? 1) - 1;
      if (left > 0) consumers.set(systemId, left);
      else consumers.delete(systemId);
    };
  };

  return {
    useData(systemId, active = true) {
      useEffect(() => (active && systemId ? acquire(systemId) : undefined), [systemId, active]);
      return useStore(store, (s) => s.systems[systemId] ?? empty) as SystemDataState<T>;
    },
    reload: (systemId) => load(systemId),
    dispose() {
      unsubscribe();
      epoch++;
    },
  };
}
