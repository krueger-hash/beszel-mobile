/**
 * Systems, their details and the user's alerts for one hub, kept live.
 *
 * Changes are queued and committed to the store at most once per frame, and only
 * systems whose values changed get a new object, so one changed system re-renders
 * one card. The cache is written at most every CACHE_WRITE_INTERVAL_MS.
 */
import {
  ALERT_FIELDS,
  DETAILS_FIELDS,
  SYSTEM_FIELDS,
  isAlertRecord,
  isDetailsRecord,
  isSystemRecord,
  toSystem,
  type AlertRecord,
  type SystemDetailsRecord,
  type SystemRecord,
} from './records';
import { listAll, type Feed, type FeedContext, type LoadResult, type RecordEvent } from './session';
import { writeCachedSystems, type CachedSystems, type KeyValueStore } from './storage';
import type { HubStore } from './store';
import type { System } from './types';

export const CACHE_WRITE_INTERVAL_MS = 5_000;

export type FrameScheduler = (callback: () => void) => () => void;

type Kind = 'systems' | 'details' | 'alerts';

interface Pending {
  /** A full list from a load, replacing everything of that kind. */
  replace: Partial<Record<Kind, Map<string, unknown>>>;
  /** Single changes by id; null deletes. */
  changes: Record<Kind, Map<string, unknown>>;
}

const emptyPending = (): Pending => ({
  replace: {},
  changes: { systems: new Map(), details: new Map(), alerts: new Map() },
});

function sameSystem(a: System | undefined, b: System): boolean {
  return a !== undefined && JSON.stringify(a) === JSON.stringify(b);
}

function rank(system: System): number {
  if (system.status === 'down') return 0;
  if (system.needsAttention) return 1;
  return 2;
}

export function orderSystemIds(systems: Readonly<Record<string, System>>): string[] {
  return Object.values(systems)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
        a.id.localeCompare(b.id),
    )
    .map((s) => s.id);
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export interface LiveSystemsOptions {
  hubId: string;
  store: HubStore;
  storage: KeyValueStore;
  scheduleFrame: FrameScheduler;
  now(): number;
  cached: CachedSystems | null;
}

const COLLECTIONS: Record<Kind, { collection: string; fields: string; sort?: string }> = {
  systems: { collection: 'systems', fields: SYSTEM_FIELDS, sort: '+name' },
  details: { collection: 'system_details', fields: DETAILS_FIELDS },
  alerts: { collection: 'alerts', fields: ALERT_FIELDS },
};

const VALID: Record<Kind, (value: unknown) => boolean> = {
  systems: isSystemRecord,
  details: isDetailsRecord,
  alerts: isAlertRecord,
};

/** Details are keyed by system, everything else by record id. */
const keyOf = (kind: Kind, record: unknown): string =>
  kind === 'details' ? (record as SystemDetailsRecord).system : (record as { id: string }).id;

export class LiveSystems {
  private readonly opts: LiveSystemsOptions;
  private readonly systems = new Map<string, SystemRecord>();
  private readonly details = new Map<string, SystemDetailsRecord>();
  private readonly alerts = new Map<string, AlertRecord>();
  private activeAlertCounts = new Map<string, number>();
  private pending = emptyPending();
  private cancelFrame: (() => void) | null = null;
  private cacheTimer: ReturnType<typeof setTimeout> | null = null;
  private cacheDirty = false;
  private disposed = false;

  readonly feeds: readonly Feed[];

  constructor(opts: LiveSystemsOptions) {
    this.opts = opts;
    for (const s of opts.cached?.systems ?? []) if (isSystemRecord(s)) this.systems.set(s.id, s);
    for (const d of opts.cached?.details ?? [])
      if (isDetailsRecord(d)) this.details.set(d.system, d);
    for (const a of opts.cached?.alerts ?? []) if (isAlertRecord(a)) this.alerts.set(a.id, a);
    this.activeAlertCounts = this.countActiveAlerts();
    this.feeds = (Object.keys(COLLECTIONS) as Kind[]).map((kind) => ({
      name: kind,
      load: (ctx: FeedContext) => this.load(ctx, kind),
      topics: [
        {
          topic: `${COLLECTIONS[kind].collection}/*`,
          query: { fields: COLLECTIONS[kind].fields },
          onEvent: (e: RecordEvent) => this.onEvent(kind, e),
        },
      ],
    }));
  }

  /** Mapped systems for the initial store state. */
  initialSystems(): Record<string, System> {
    const result: Record<string, System> = {};
    for (const record of this.systems.values()) result[record.id] = this.map(record);
    return result;
  }

  initialAlerts(): AlertRecord[] {
    return [...this.alerts.values()];
  }

  /** Applies a record the hub returned, for example after pausing. */
  applySystem(record: unknown): void {
    if (!isSystemRecord(record)) return;
    const merged = { ...this.systems.get(record.id), ...record };
    this.queue(() => this.pending.changes.systems.set(record.id, merged));
  }

  /** Stops for good. `discard` skips the final cache write, for a removed hub. */
  dispose(mode: 'persist' | 'discard' = 'persist'): void {
    if (this.disposed) return;
    if (mode === 'persist') {
      this.flushNow();
      this.writeCache();
    }
    this.disposed = true;
    this.cancelFrame?.();
    this.cancelFrame = null;
    if (this.cacheTimer) clearTimeout(this.cacheTimer);
    this.cacheTimer = null;
  }

  /** Writes pending changes and the cache now, for example before going to the background. */
  persist(): void {
    if (this.disposed) return;
    this.flushNow();
    if (this.cacheTimer) clearTimeout(this.cacheTimer);
    this.cacheTimer = null;
    this.writeCache();
  }

  private map(record: SystemRecord): System {
    return toSystem(
      record,
      this.activeAlertCounts.get(record.id) ?? 0,
      this.details.get(record.id),
    );
  }

  private async load(ctx: FeedContext, kind: Kind): Promise<LoadResult> {
    const { collection, fields, sort } = COLLECTIONS[kind];
    const result = await listAll<unknown>(ctx, collection, { fields, sort });
    if (!result.ok) {
      // Details are extra: a hub without the collection still shows its systems.
      if (kind === 'details' && result.problem === 'notFound') return { ok: true };
      return result;
    }
    if (!ctx.isCurrent() || this.disposed) return { ok: false, problem: 'cancelled' };
    const records = new Map<string, unknown>();
    for (const record of result.data) {
      if (VALID[kind](record)) records.set(keyOf(kind, record), record);
    }
    this.queue(() => {
      this.pending.replace[kind] = records;
      this.pending.changes[kind].clear();
    });
    // Commit now, so the store holds the data before the session reports it loaded.
    this.flushNow();
    return { ok: true };
  }

  private onEvent(kind: Kind, event: RecordEvent): void {
    if (!VALID[kind](event.record)) return;
    const record = event.record;
    this.queue(() =>
      this.pending.changes[kind].set(
        keyOf(kind, record),
        event.action === 'delete' ? null : record,
      ),
    );
  }

  private queue(change: () => void): void {
    if (this.disposed) return;
    change();
    this.cancelFrame ??= this.opts.scheduleFrame(() => {
      this.cancelFrame = null;
      this.flush();
    });
  }

  private flushNow(): void {
    if (this.cancelFrame) {
      this.cancelFrame();
      this.cancelFrame = null;
      this.flush();
    }
  }

  private countActiveAlerts(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const alert of this.alerts.values()) {
      if (alert.triggered) counts.set(alert.system, (counts.get(alert.system) ?? 0) + 1);
    }
    return counts;
  }

  /** Applies a replacement and single changes to one map; returns the touched keys. */
  private apply<T>(target: Map<string, T>, kind: Kind, touched: Set<string>): boolean {
    const replace = this.pending.replace[kind] as Map<string, T> | undefined;
    const changes = this.pending.changes[kind] as Map<string, T | null>;
    if (!replace && changes.size === 0) return false;
    if (replace) {
      for (const key of target.keys()) touched.add(key);
      target.clear();
      for (const [key, value] of replace) {
        target.set(key, value);
        touched.add(key);
      }
    }
    for (const [key, value] of changes) {
      touched.add(key);
      if (value) target.set(key, value);
      else target.delete(key);
    }
    return true;
  }

  /** One store commit for everything queued since the last frame. */
  private flush(): void {
    if (this.disposed) return;
    const touched = new Set<string>();
    const changedSystems = this.apply(this.systems, 'systems', touched);
    const changedDetails = this.apply(this.details, 'details', touched);
    const alertKeys = new Set<string>();
    if (this.apply(this.alerts, 'alerts', alertKeys)) {
      const counts = this.countActiveAlerts();
      for (const id of new Set([...counts.keys(), ...this.activeAlertCounts.keys()])) {
        if ((counts.get(id) ?? 0) !== (this.activeAlertCounts.get(id) ?? 0)) touched.add(id);
      }
      this.activeAlertCounts = counts;
    }
    this.pending = emptyPending();
    if (changedSystems || changedDetails || alertKeys.size > 0) {
      this.cacheDirty = true;
      this.scheduleCacheWrite();
    }
    const state = this.opts.store.getState();
    if (state.activeHubId !== this.opts.hubId) return;
    if (alertKeys.size > 0) this.opts.store.setState({ alerts: this.initialAlerts() });
    if (touched.size === 0) return;

    const prev = state.systems;
    let next: Record<string, System> | null = null;
    for (const id of touched) {
      const record = this.systems.get(id);
      if (!record) {
        if (id in prev) {
          next ??= { ...prev };
          delete next[id];
        }
        continue;
      }
      const system = this.map(record);
      if (!sameSystem(prev[id], system)) {
        next ??= { ...prev };
        next[id] = system;
      }
    }
    if (!next) return;
    const ids = orderSystemIds(next);
    this.opts.store.setState({
      systems: next,
      systemIds: sameIds(ids, state.systemIds) ? state.systemIds : ids,
    });
  }

  private scheduleCacheWrite(): void {
    if (this.cacheTimer || this.disposed) return;
    this.cacheTimer = setTimeout(() => {
      this.cacheTimer = null;
      this.writeCache();
    }, CACHE_WRITE_INTERVAL_MS);
  }

  private writeCache(): void {
    if (!this.cacheDirty || this.disposed) return;
    this.cacheDirty = false;
    const state = this.opts.store.getState();
    const savedAt =
      state.activeHubId === this.opts.hubId && state.connection === 'live'
        ? this.opts.now()
        : (state.dataTime ?? this.opts.now());
    writeCachedSystems(this.opts.storage, this.opts.hubId, {
      savedAt,
      systems: [...this.systems.values()],
      details: [...this.details.values()],
      alerts: [...this.alerts.values()],
    });
  }
}
