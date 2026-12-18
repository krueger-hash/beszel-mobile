/**
 * Alert, alert history and quiet hours records as a 0.21.2 hub sends them, and their typed
 * values. Field meanings: Beszel `internal/site/src/types.d.ts` and `internal/alerts`.
 */
import type { AlertRecord } from '../records';
import type { Alert, AlertHistoryEntry, QuietHours } from './types';

export const HISTORY_FIELDS =
  'id,alert_id,system,name,monitor_name,value,created,resolved,expand.system.name';
export const QUIET_HOURS_FIELDS = 'id,system,type,start,end';

export interface AlertHistoryRecord {
  id: string;
  alert_id?: string;
  system?: string;
  name?: string;
  /** Network monitor alerts: which monitor. Newer hubs only. */
  monitor_name?: string;
  value?: number;
  /** PocketBase date, such as `2026-12-17 09:31:02.123Z`. */
  created?: string;
  /** Empty while active. */
  resolved?: string | null;
  expand?: { system?: { name?: string } };
}

export interface QuietHoursRecord {
  id: string;
  /** Empty for all systems. */
  system?: string;
  type?: string;
  start?: string;
  end?: string;
}

const STORAGE_POOL_PREFIX = 'Storage Pool: ';

/** A PocketBase date in ms since the epoch, or null when empty or unreadable. */
export function parseHubDate(value: unknown): number | null {
  if (typeof value !== 'string' || value === '') return null;
  const time = Date.parse(value.replace(' ', 'T'));
  return Number.isFinite(time) ? time : null;
}

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function toAlert(record: AlertRecord): Alert | null {
  if (!record.name) return null;
  return {
    id: record.id,
    systemId: record.system,
    kind: record.name,
    threshold: finite(record.value) ?? 0,
    durationMinutes: finite(record.min) ?? 0,
    active: record.triggered === true,
  };
}

export function isHistoryRecord(value: unknown): value is AlertHistoryRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as AlertHistoryRecord).id === 'string'
  );
}

export function toHistoryEntry(record: AlertHistoryRecord): AlertHistoryEntry | null {
  const startedAt = parseHubDate(record.created);
  if (startedAt === null || !record.name || !record.system) return null;
  const pool = record.name.startsWith(STORAGE_POOL_PREFIX);
  return {
    id: record.id,
    alertId: !pool && record.alert_id ? record.alert_id : null,
    systemId: record.system,
    systemName: record.expand?.system?.name || null,
    kind: pool ? 'StoragePool' : record.name,
    subject: pool
      ? record.name.slice(STORAGE_POOL_PREFIX.length)
      : record.monitor_name
        ? record.monitor_name
        : null,
    value: pool ? null : finite(record.value),
    startedAt,
    resolvedAt: parseHubDate(record.resolved),
  };
}

export function isQuietHoursRecord(value: unknown): value is QuietHoursRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as QuietHoursRecord).id === 'string'
  );
}

export function toQuietHours(record: QuietHoursRecord): QuietHours | null {
  const start = parseHubDate(record.start);
  const end = parseHubDate(record.end);
  if (start === null || end === null) return null;
  if (record.type !== 'daily' && record.type !== 'one-time') return null;
  return {
    id: record.id,
    systemId: record.system ? record.system : null,
    repeat: record.type === 'daily' ? 'daily' : 'once',
    start,
    end,
  };
}

/** Newest first; ties by id, as the hub sorts with `-created,-id`. */
export function compareHistory(a: AlertHistoryRecord, b: AlertHistoryRecord): number {
  const at = parseHubDate(a.created) ?? 0;
  const bt = parseHubDate(b.created) ?? 0;
  if (at !== bt) return bt - at;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}
