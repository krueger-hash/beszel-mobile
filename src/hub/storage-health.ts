/**
 * Disks (S.M.A.R.T.) and storage pools (ZFS and Btrfs) of one system, kept current while a
 * screen shows them.
 *
 * Loads the system's `smart_devices` and `zfs_pools` records as a session feed, so they load
 * again after a reconnect, and follows their live events meanwhile, as the web dashboard does.
 * The hub itself asks agents for this data, by default once an hour; a pool's health also follows
 * each agent report. The app never asks the hub to fetch it anew (view only).
 *
 * Saved per hub and system in the key-value store, so a second visit shows the last known
 * disks and pools at once; at most CACHE_ENTRIES systems per hub, cleared with the hub.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import type { HubCore } from './hub';
import {
  DISK_FIELDS,
  POOL_FIELDS,
  byName,
  isDisk,
  isPool,
  toDisk,
  toPool,
} from './storage-health-records';
import type { Disk, StoragePool, SystemStorage } from './storage-health-types';
import { listAll, type Feed, type FeedContext, type LoadResult, type RecordEvent } from './session';
import type { HubState } from './store';

export interface StorageWatchOptions {
  /** Default true. Inactive watches keep their data but hold no subscription. */
  active?: boolean;
}

export interface StorageWatch {
  current(): SystemStorage;
  setActive(active: boolean): void;
  stop(): void;
}

export interface StorageHealth {
  /**
   * The disks and storage pools of a system, kept current while `active` (default true). Pass
   * whether the screen is focused: screens stay mounted under the ones opened from them.
   */
  useSystemStorage(systemId: string, options?: StorageWatchOptions): SystemStorage;
}

export interface StorageHealthDeps {
  /** Its `storage` holds the saved data, so that `clearHubData` reaches it. */
  core: Pick<HubCore, 'attach' | 'request' | 'getState' | 'subscribe' | 'storage'>;
  now(): number;
}

/** Saved systems per hub; the least recently shown go first. */
export const CACHE_ENTRIES = 30;
/** How long data nobody watches stays in memory, for going back and forth. */
export const KEEP_UNWATCHED_MS = 30_000;

export const storageKey = (hubId: string, systemId: string) =>
  `hub.${hubId}.storage.${systemId}.v1`;
const indexKey = (hubId: string) => `hub.${hubId}.storage.index.v1`;

interface Saved {
  savedAt: number;
  disks: Disk[];
  pools: StoragePool[];
}

interface Watcher {
  systemId: string;
  active: boolean;
  onChange: () => void;
  entry: Entry | null;
}

interface Entry {
  key: string;
  hubId: string;
  systemId: string;
  snapshot: SystemStorage;
  watchers: Set<Watcher>;
  detachFeed: (() => void) | null;
  dropTimer: ReturnType<typeof setTimeout> | null;
  dropped: boolean;
}

/** Nothing known yet. One object, for stable snapshots. */
export const EMPTY_STORAGE: SystemStorage = Object.freeze({
  status: 'loading',
  disks: [],
  pools: [],
  confirmedAt: null,
  problem: null,
});

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

type Kind = 'disk' | 'pool';

export function createStorageHealth(deps: StorageHealthDeps): StorageHealth & {
  watch(systemId: string, onChange: () => void, options?: StorageWatchOptions): StorageWatch;
  peek(systemId: string): SystemStorage;
  dispose(): void;
} {
  const { core } = deps;
  const { storage } = core;
  const entries = new Map<string, Entry>();
  const watchers = new Set<Watcher>();
  let unsubscribeCore: (() => void) | null = null;
  let lastActiveHubId: string | null = null;
  let lastHubIds = '';

  // --- Saved data ---

  function readSaved(hubId: string, systemId: string): Saved | null {
    const text = storage.getString(storageKey(hubId, systemId));
    if (text === undefined) return null;
    try {
      const saved = JSON.parse(text) as Partial<Saved>;
      if (typeof saved.savedAt !== 'number') return null;
      return {
        savedAt: saved.savedAt,
        disks: Array.isArray(saved.disks) ? saved.disks.filter(isDisk) : [],
        pools: Array.isArray(saved.pools) ? saved.pools.filter(isPool) : [],
      };
    } catch {
      return null;
    }
  }

  function writeSaved(entry: Entry): void {
    if (entry.dropped) return;
    // A hub removed meanwhile must not get its data back.
    if (!core.getState().hubs.some((h) => h.id === entry.hubId)) return;
    const { disks, pools, confirmedAt } = entry.snapshot;
    const saved: Saved = {
      savedAt: confirmedAt ?? deps.now(),
      disks: [...disks],
      pools: [...pools],
    };
    storage.set(storageKey(entry.hubId, entry.systemId), JSON.stringify(saved));
    let index: string[] = [];
    try {
      const parsed = JSON.parse(storage.getString(indexKey(entry.hubId)) ?? '[]') as unknown;
      if (Array.isArray(parsed)) index = parsed.filter((v): v is string => typeof v === 'string');
    } catch {
      index = [];
    }
    index = [entry.systemId, ...index.filter((v) => v !== entry.systemId)];
    for (const old of index.splice(CACHE_ENTRIES)) storage.remove(storageKey(entry.hubId, old));
    storage.set(indexKey(entry.hubId), JSON.stringify(index));
  }

  // --- Entries ---

  function createEntry(hubId: string, systemId: string): Entry {
    const saved = readSaved(hubId, systemId);
    const entry: Entry = {
      key: `${hubId}|${systemId}`,
      hubId,
      systemId,
      snapshot: saved
        ? {
            status: 'saved',
            disks: saved.disks,
            pools: saved.pools,
            confirmedAt: saved.savedAt,
            problem: null,
          }
        : EMPTY_STORAGE,
      watchers: new Set(),
      detachFeed: null,
      dropTimer: null,
      dropped: false,
    };
    entries.set(entry.key, entry);
    return entry;
  }

  function entryFor(systemId: string): Entry | null {
    const hubId = core.getState().activeHubId;
    if (!hubId) return null;
    return entries.get(`${hubId}|${systemId}`) ?? createEntry(hubId, systemId);
  }

  function setSnapshot(entry: Entry, patch: Partial<SystemStorage>): void {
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
    return [...entry.watchers].some((w) => w.active);
  }

  function updateFeed(entry: Entry): void {
    const wanted = wantsFeed(entry);
    if (wanted && !entry.detachFeed) {
      entry.detachFeed = core.attach(feedFor(entry));
    } else if (!wanted && entry.detachFeed) {
      entry.detachFeed();
      entry.detachFeed = null;
    }
  }

  function feedFor(entry: Entry): Feed {
    const query = { filter: `system='${entry.systemId}'` };
    return {
      name: `storage ${entry.systemId}`,
      load: (ctx) => {
        // Feeds reach every session; this one belongs to one hub.
        if (ctx.hubId !== entry.hubId) return Promise.resolve({ ok: true });
        return load(entry, ctx);
      },
      topics: SAFE_ID.test(entry.systemId)
        ? [
            {
              topic: 'smart_devices/*',
              query,
              droppable: true,
              onEvent: (event) => onEvent(entry, 'disk', event),
            },
            {
              topic: 'zfs_pools/*',
              query,
              droppable: true,
              onEvent: (event) => onEvent(entry, 'pool', event),
            },
          ]
        : [],
    };
  }

  function onEvent(entry: Entry, kind: Kind, event: RecordEvent): void {
    if (entry.dropped) return;
    const id = (event.record as { id?: unknown } | null)?.id;
    if (typeof id !== 'string') return;
    const item =
      event.action === 'delete'
        ? null
        : kind === 'disk'
          ? toDisk(event.record)
          : toPool(event.record);
    if (item && item.systemId !== entry.systemId) return;
    const { snapshot } = entry;
    const now = deps.now();
    if (kind === 'disk') {
      const disks = replace(snapshot.disks, id, item as Disk | null);
      if (disks === snapshot.disks) return;
      setSnapshot(entry, { disks, confirmedAt: now });
    } else {
      const pools = replace(snapshot.pools, id, item as StoragePool | null);
      if (pools === snapshot.pools) return;
      setSnapshot(entry, { pools, confirmedAt: now });
    }
    writeSaved(entry);
  }

  async function load(entry: Entry, ctx: FeedContext): Promise<LoadResult> {
    if (!SAFE_ID.test(entry.systemId)) {
      setSnapshot(entry, { status: 'failed', problem: 'notFound' });
      return { ok: true };
    }
    const filter = `system='${entry.systemId}'`;
    const [disks, pools] = await Promise.all([
      listAll<unknown>(ctx, 'smart_devices', { fields: DISK_FIELDS, sort: 'name', filter }),
      listAll<unknown>(ctx, 'zfs_pools', { fields: POOL_FIELDS, sort: 'name', filter }),
    ]);
    if (!ctx.isCurrent() || entry.dropped) return { ok: false, problem: 'cancelled' };
    for (const result of [disks, pools]) {
      // Not an answer about this data: the session retries on its own schedule.
      if (!result.ok && ['cancelled', 'unreachable', 'signInRequired'].includes(result.problem)) {
        return { ok: false, problem: result.problem };
      }
    }
    if (!disks.ok && !pools.ok) {
      setSnapshot(entry, { status: 'failed', problem: disks.problem });
      return { ok: false, problem: disks.problem };
    }
    // One refused part (a hub without one of the collections) leaves the other to show.
    const { snapshot } = entry;
    setSnapshot(entry, {
      status: 'ready',
      disks: disks.ok ? mapAll(disks.data, toDisk) : snapshot.disks,
      pools: pools.ok ? mapAll(pools.data, toPool) : snapshot.pools,
      confirmedAt: deps.now(),
      problem: null,
    });
    writeSaved(entry);
    return { ok: true };
  }

  // --- Following the hub ---

  function onCoreChange(state: HubState): void {
    const hubIds = state.hubs.map((h) => h.id).join(',');
    if (hubIds !== lastHubIds) {
      lastHubIds = hubIds;
      for (const entry of [...entries.values()]) {
        if (state.hubs.some((h) => h.id === entry.hubId)) continue;
        // A removed hub: forget its data, saved data included (clearHubData did that).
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
  }

  function followCore(): void {
    if (unsubscribeCore) return;
    const state = core.getState();
    lastActiveHubId = state.activeHubId;
    lastHubIds = state.hubs.map((h) => h.id).join(',');
    unsubscribeCore = core.subscribe(onCoreChange);
  }

  function acquire(watcher: Watcher): void {
    const entry = entryFor(watcher.systemId);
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

  const api = {
    watch(systemId: string, onChange: () => void, options: StorageWatchOptions = {}): StorageWatch {
      const watcher: Watcher = { systemId, active: options.active ?? true, onChange, entry: null };
      followCore();
      watchers.add(watcher);
      acquire(watcher);
      return {
        current: () => watcher.entry?.snapshot ?? EMPTY_STORAGE,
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

    peek(systemId: string): SystemStorage {
      const entry = entryFor(systemId);
      if (!entry) return EMPTY_STORAGE;
      scheduleDrop(entry);
      return entry.snapshot;
    },

    useSystemStorage(systemId: string, options: StorageWatchOptions = {}): SystemStorage {
      const active = options.active ?? true;
      const activeRef = useRef(active);
      activeRef.current = active;
      const watchRef = useRef<StorageWatch | null>(null);
      const subscribe = useCallback(
        (onChange: () => void) => {
          const watch = api.watch(systemId, onChange, { active: activeRef.current });
          watchRef.current = watch;
          return () => {
            watch.stop();
            if (watchRef.current === watch) watchRef.current = null;
          };
        },
        [systemId],
      );
      useEffect(() => {
        watchRef.current?.setActive(active);
      }, [active]);
      return useSyncExternalStore(subscribe, () => api.peek(systemId));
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

function mapAll<T extends { id: string; name: string }>(
  records: readonly unknown[],
  map: (record: unknown) => T | null,
): T[] {
  return records
    .map(map)
    .filter((v): v is T => v !== null)
    .sort(byName);
}

/** The list with the item of `id` replaced, added or (for null) removed; the same list if equal. */
function replace<T extends { id: string; name: string }>(
  items: readonly T[],
  id: string,
  item: T | null,
): readonly T[] {
  const at = items.findIndex((i) => i.id === id);
  if (item === null) return at < 0 ? items : items.filter((i) => i.id !== id);
  if (at >= 0 && JSON.stringify(items[at]) === JSON.stringify(item)) return items;
  const next = at < 0 ? [...items, item] : items.map((i) => (i.id === id ? item : i));
  return at < 0 ? next.sort(byName) : next;
}
