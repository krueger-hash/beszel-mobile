/**
 * The signed-in user's alerts, alert history and quiet hours on the active hub, kept live and
 * saved per hub under `hub.<id>.alerts.v1`, so removing the hub removes them too.
 *
 * Alert records themselves are loaded once, by the systems feed (which counts active alerts),
 * and shared through the hub store; this module maps them and adds history and quiet hours.
 */
import type { HubCore } from '../hub';
import type { AlertRecord } from '../records';
import {
  listAll,
  type Feed,
  type FeedContext,
  type LoadResult,
  type RecordEvent,
  type RequestResult,
} from '../session';
import type { HubState } from '../store';
import type { ActionProblem } from '../types';
import { createAlertsHooks, createAlertsStore, emptyAlertsState, type AlertsHooks } from './hooks';
import { alertKindSpec, checkDuration, checkThreshold } from './kinds';
import { checkQuietHoursInput, toQuietHoursRecord, type TimeZone } from './quiet-hours';
import {
  HISTORY_FIELDS,
  QUIET_HOURS_FIELDS,
  compareHistory,
  isHistoryRecord,
  isQuietHoursRecord,
  toAlert,
  toHistoryEntry,
  toQuietHours,
  type AlertHistoryRecord,
  type QuietHoursRecord,
} from './records';
import type {
  Alert,
  AlertActionResult,
  AlertHistoryEntry,
  AlertKind,
  QuietHours,
  QuietHoursInput,
  SaveAlertsInput,
} from './types';

/** History entries per page. */
export const HISTORY_PAGE_SIZE = 50;
/** Saved data is written at most this often. */
export const ALERTS_CACHE_DELAY_MS = 2_000;

const USER_ALERTS = '/api/beszel/user-alerts';
const HISTORY_PATH = '/api/collections/alerts_history/records';
const QUIET_HOURS_PATH = '/api/collections/quiet_hours/records';

export interface Alerts extends AlertsHooks {
  /** Loads the next page of older history entries, if any. */
  loadOlderHistory(): Promise<void>;
  /** Adds or changes one kind of alert on several systems through the hub's user-alerts route. */
  saveAlerts(input: SaveAlertsInput): Promise<AlertActionResult>;
  removeAlerts(input: {
    kind: AlertKind;
    systemIds: readonly string[];
  }): Promise<AlertActionResult>;
  /** Creates quiet hours, or changes the window with `id`. */
  saveQuietHours(input: QuietHoursInput, id?: string): Promise<AlertActionResult>;
  deleteQuietHours(id: string): Promise<AlertActionResult>;
  /** Writes saved data now and stops following the hub, for tests and shutdown. */
  dispose(): void;
}

type Core = Pick<HubCore, 'attach' | 'request' | 'getState' | 'subscribe' | 'storage' | 'refresh'>;

export interface AlertsOptions {
  now?: () => number;
  zone?: TimeZone;
}

interface CachedAlerts {
  page: AlertHistoryRecord[];
  open: AlertHistoryRecord[];
  hasMore: boolean;
  quietHours: QuietHoursRecord[];
}

const cacheKey = (hubId: string) => `hub.${hubId}.alerts.v1`;

/** A 400 is the hub refusing the values as bad data. */
const failure = (result: { problem: ActionProblem; status?: number }): AlertActionResult => ({
  ok: false,
  problem: result.status === 400 ? 'invalid' : result.problem,
});

const quote = (value: string) => JSON.stringify(value);

export function createAlerts(core: Core, options: AlertsOptions = {}): Alerts {
  const now = options.now ?? (() => Date.now());
  const store = createAlertsStore();

  let hubId: string | null = null;
  /** Newest entries, contiguous from the top, as paged; plus every entry still open. */
  let page = new Map<string, AlertHistoryRecord>();
  let open = new Map<string, AlertHistoryRecord>();
  let quiet = new Map<string, QuietHoursRecord>();
  let alertRecords: readonly AlertRecord[] | null = null;
  let cacheTimer: ReturnType<typeof setTimeout> | null = null;
  let olderRun = 0;

  const hubExists = (id: string) => core.getState().hubs.some((h) => h.id === id);

  const writeCache = () => {
    if (cacheTimer) clearTimeout(cacheTimer);
    cacheTimer = null;
    if (!hubId || !hubExists(hubId)) return;
    const state = store.getState();
    const cached: CachedAlerts = {
      page: [...page.values()].sort(compareHistory),
      open: [...open.values()],
      hasMore: state.hasMoreHistory,
      quietHours: [...quiet.values()],
    };
    core.storage.set(cacheKey(hubId), JSON.stringify(cached));
  };

  const scheduleCache = () => {
    cacheTimer ??= setTimeout(writeCache, ALERTS_CACHE_DELAY_MS);
  };

  const readCache = (id: string): CachedAlerts | null => {
    const text = core.storage.getString(cacheKey(id));
    if (text === undefined) return null;
    try {
      const value = JSON.parse(text) as Partial<CachedAlerts>;
      return {
        page: Array.isArray(value.page) ? value.page.filter(isHistoryRecord) : [],
        open: Array.isArray(value.open) ? value.open.filter(isHistoryRecord) : [],
        hasMore: value.hasMore === true,
        quietHours: Array.isArray(value.quietHours)
          ? value.quietHours.filter(isQuietHoursRecord)
          : [],
      };
    } catch {
      return null;
    }
  };

  const publishHistory = () => {
    const records = new Map(page);
    for (const [id, record] of open) records.set(id, record);
    const entries: AlertHistoryEntry[] = [];
    for (const record of [...records.values()].sort(compareHistory)) {
      const entry = toHistoryEntry(record);
      if (entry) entries.push(entry);
    }
    store.setState({ history: entries });
  };

  const publishQuietHours = () => {
    const windows: QuietHours[] = [];
    for (const record of quiet.values()) {
      const window = toQuietHours(record);
      if (window) windows.push(window);
    }
    windows.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    store.setState({ quietHours: windows });
  };

  const publishAlerts = (records: readonly AlertRecord[]) => {
    alertRecords = records;
    const alerts: Record<string, Alert> = {};
    for (const record of records) {
      const alert = toAlert(record);
      if (alert) alerts[alert.id] = alert;
    }
    store.setState({ alerts });
  };

  /** Shows the saved data of another hub, or nothing. */
  const switchTo = (id: string | null) => {
    if (hubId) writeCache();
    hubId = id;
    olderRun++;
    page = new Map();
    open = new Map();
    quiet = new Map();
    const cached = id ? readCache(id) : null;
    store.setState(emptyAlertsState(id), true);
    if (cached) {
      for (const r of cached.page) page.set(r.id, r);
      for (const r of cached.open) open.set(r.id, r);
      for (const r of cached.quietHours) quiet.set(r.id, r);
      store.setState({
        historyLoaded: true,
        hasMoreHistory: cached.hasMore,
        quietHoursLoaded: true,
      });
      publishHistory();
      publishQuietHours();
    }
  };

  const sync = (state: HubState) => {
    const active = state.activeHubId;
    const target = active && state.hubs.some((h) => h.id === active) ? active : null;
    if (target !== hubId) switchTo(target);
    if (state.alerts !== alertRecords) publishAlerts(state.alerts);
  };

  // --- History ---

  const oldestPaged = (): AlertHistoryRecord | null => {
    let oldest: AlertHistoryRecord | null = null;
    for (const record of page.values()) {
      if (!oldest || compareHistory(record, oldest) > 0) oldest = record;
    }
    return oldest;
  };

  const fetchPage = (
    request: Core['request'],
    after: AlertHistoryRecord | null,
  ): Promise<RequestResult<{ items?: unknown[] }>> => {
    const filter = after
      ? `created < ${quote(after.created ?? '')} || (created = ${quote(after.created ?? '')} && id < ${quote(after.id)})`
      : undefined;
    return request<{ items?: unknown[] }>({
      path: HISTORY_PATH,
      query: {
        fields: HISTORY_FIELDS,
        expand: 'system',
        sort: '-created,-id',
        page: 1,
        perPage: HISTORY_PAGE_SIZE,
        skipTotal: 1,
        filter,
      },
    });
  };

  const loadHistory = async (ctx: FeedContext): Promise<LoadResult> => {
    const [first, stillOpen] = await Promise.all([
      fetchPage(ctx.request, null),
      listAll<unknown>(ctx, 'alerts_history', {
        fields: HISTORY_FIELDS,
        expand: 'system',
        sort: '-created',
        filter: 'resolved = null',
      }),
    ]);
    if (!first.ok) return first;
    if (!stillOpen.ok) return stillOpen;
    if (!ctx.isCurrent() || ctx.hubId !== hubId) return { ok: false, problem: 'cancelled' };
    const items = Array.isArray(first.data?.items) ? first.data.items : [];
    page = new Map();
    open = new Map();
    for (const record of items) if (isHistoryRecord(record)) page.set(record.id, record);
    for (const record of stillOpen.data) if (isHistoryRecord(record)) open.set(record.id, record);
    olderRun++;
    store.setState({
      historyLoaded: true,
      hasMoreHistory: items.length >= HISTORY_PAGE_SIZE,
      loadingOlder: false,
      olderFailed: false,
    });
    publishHistory();
    scheduleCache();
    return { ok: true };
  };

  const onHistoryEvent = (event: RecordEvent) => {
    if (!isHistoryRecord(event.record)) return;
    const record = event.record;
    if (event.action === 'delete') {
      page.delete(record.id);
      open.delete(record.id);
    } else {
      // Keep the expanded system name an update may lack.
      const known = page.get(record.id) ?? open.get(record.id);
      const merged = { ...record, expand: record.expand ?? known?.expand };
      if (merged.resolved) open.delete(record.id);
      else open.set(record.id, merged);
      const oldest = oldestPaged();
      const inWindow =
        event.action === 'create' ||
        page.has(record.id) ||
        !store.getState().hasMoreHistory ||
        !oldest ||
        compareHistory(merged, oldest) <= 0;
      if (inWindow) page.set(record.id, merged);
    }
    publishHistory();
    scheduleCache();
  };

  const loadOlderHistory = async () => {
    const state = store.getState();
    if (!hubId || !state.historyLoaded || !state.hasMoreHistory || state.loadingOlder) return;
    const run = ++olderRun;
    store.setState({ loadingOlder: true, olderFailed: false });
    const result = await fetchPage(core.request, oldestPaged());
    if (run !== olderRun) return;
    if (!result.ok) {
      store.setState({ loadingOlder: false, olderFailed: true });
      return;
    }
    const items = Array.isArray(result.data?.items) ? result.data.items : [];
    for (const record of items) if (isHistoryRecord(record)) page.set(record.id, record);
    store.setState({ loadingOlder: false, hasMoreHistory: items.length >= HISTORY_PAGE_SIZE });
    publishHistory();
  };

  // --- Quiet hours ---

  const loadQuietHours = async (ctx: FeedContext): Promise<LoadResult> => {
    const result = await listAll<unknown>(ctx, 'quiet_hours', { fields: QUIET_HOURS_FIELDS });
    if (!result.ok) return result;
    if (!ctx.isCurrent() || ctx.hubId !== hubId) return { ok: false, problem: 'cancelled' };
    quiet = new Map();
    for (const record of result.data) if (isQuietHoursRecord(record)) quiet.set(record.id, record);
    store.setState({ quietHoursLoaded: true });
    publishQuietHours();
    scheduleCache();
    return { ok: true };
  };

  const applyQuietHours = (action: RecordEvent['action'], record: unknown) => {
    if (!isQuietHoursRecord(record)) return;
    if (action === 'delete') quiet.delete(record.id);
    else quiet.set(record.id, record);
    publishQuietHours();
    scheduleCache();
  };

  const feeds: Feed[] = [
    {
      name: 'alertHistory',
      load: loadHistory,
      topics: [
        {
          topic: 'alerts_history/*',
          query: { fields: HISTORY_FIELDS, expand: 'system' },
          onEvent: onHistoryEvent,
        },
      ],
    },
    {
      name: 'quietHours',
      load: loadQuietHours,
      topics: [
        {
          topic: 'quiet_hours/*',
          query: { fields: QUIET_HOURS_FIELDS },
          onEvent: (e) => applyQuietHours(e.action, e.record),
        },
      ],
    },
  ];

  sync(core.getState());
  const unsubscribe = core.subscribe(sync);
  const detach = feeds.map((feed) => core.attach(feed));

  // --- Changes ---

  /** Without live updates the change would show only at the next reload, so reload now. */
  const showChange = () => {
    if (core.getState().connection !== 'live') core.refresh();
  };

  const knownSystems = (ids: readonly string[]) => {
    const systems = core.getState().systems;
    return [...new Set(ids)].filter((id) => id in systems);
  };

  const activeUserId = (): string | null => {
    const state = core.getState();
    return state.hubs.find((h) => h.id === state.activeHubId)?.userId ?? null;
  };

  return {
    ...createAlertsHooks(store),

    loadOlderHistory,

    dispose() {
      writeCache();
      unsubscribe();
      for (const d of detach) d();
      olderRun++;
    },

    async saveAlerts(input) {
      const spec = alertKindSpec(input.kind);
      const systems = knownSystems(input.systemIds);
      if (!spec || systems.length === 0) return { ok: false, problem: 'invalid' };
      const threshold = spec.threshold;
      const duration = spec.duration;
      const value = threshold ? input.threshold : 0;
      const min = duration ? input.durationMinutes : 0;
      if (threshold && !checkThreshold(threshold, value).ok)
        return { ok: false, problem: 'invalid' };
      if (duration && !checkDuration(duration, min).ok) return { ok: false, problem: 'invalid' };
      const result = await core.request({
        path: USER_ALERTS,
        method: 'POST',
        body: { name: input.kind, value, min, systems, overwrite: input.overwrite },
      });
      if (!result.ok) return failure(result);
      showChange();
      return { ok: true };
    },

    async removeAlerts({ kind, systemIds }) {
      const systems = [...new Set(systemIds)];
      if (systems.length === 0) return { ok: false, problem: 'invalid' };
      const result = await core.request({
        path: USER_ALERTS,
        method: 'DELETE',
        body: { name: kind, systems },
      });
      if (!result.ok) return failure(result);
      showChange();
      return { ok: true };
    },

    async saveQuietHours(input, id) {
      if (checkQuietHoursInput(input, now(), options.zone) !== null) {
        return { ok: false, problem: 'invalid' };
      }
      const user = activeUserId();
      if (!user) return { ok: false, problem: 'noActiveHub' };
      const forHub = hubId;
      const times = toQuietHoursRecord(input, now(), options.zone);
      const body = { ...times, system: input.systemId ?? '', ...(id ? {} : { user }) };
      const result = await core.request<unknown>({
        path: id ? `${QUIET_HOURS_PATH}/${encodeURIComponent(id)}` : QUIET_HOURS_PATH,
        method: id ? 'PATCH' : 'POST',
        query: { fields: QUIET_HOURS_FIELDS },
        body,
      });
      if (!result.ok) return failure(result);
      if (hubId === forHub) applyQuietHours('update', result.data);
      return { ok: true };
    },

    async deleteQuietHours(id) {
      const forHub = hubId;
      const result = await core.request({
        path: `${QUIET_HOURS_PATH}/${encodeURIComponent(id)}`,
        method: 'DELETE',
      });
      if (!result.ok) return failure(result);
      if (hubId === forHub) applyQuietHours('delete', { id });
      return { ok: true };
    },
  };
}
