/**
 * Terse network monitor records and their mapping to named values.
 * Field meanings: Beszel `internal/site/src/types.d.ts` at 0.21.2 (`NetworkMonitorRecord`,
 * `RawMonitorStatsRecord`); `name` only on newer hubs. Response times arrive in microseconds.
 */
import { parseHubTime } from './history-records';
import type {
  MonitorCertificate,
  MonitorHistory,
  MonitorKind,
  MonitorStatus,
  NetworkMonitor,
} from './monitors-types';

/**
 * Fields requested for monitors: the web dashboard's list plus `name` (newer hubs) and
 * `created` (to tell a new monitor from a failing one). Unknown fields are ignored.
 */
export const MONITOR_FIELDS =
  'id,system,name,target,protocol,port,server,interval,skipTlsVerify,res,resMin1h,resMax1h,resAvg1h,loss1h,enabled,certInfo,created,updated';

export const MONITOR_STATS_FIELDS = 'created,res_min,res_max,total_count,success_count,res_sum';

export interface MonitorRecord {
  id: string;
  system: string;
  /** Not sent by released hubs (0.21.2). */
  name?: string;
  target: string;
  protocol?: string;
  port?: number;
  /** DNS server for `dns` monitors. */
  server?: string;
  /** Seconds between checks. */
  interval?: number;
  skipTlsVerify?: boolean;
  /** Latest response time in microseconds; 0 when the last check failed. */
  res?: number;
  resMin1h?: number;
  resMax1h?: number;
  resAvg1h?: number;
  /** Packet loss over the last hour, 0 to 100. */
  loss1h?: number;
  enabled?: boolean;
  /** `expires` in ms since the epoch. */
  certInfo?: { expires?: number; issuer?: string } | null;
  created?: string;
  updated?: string;
}

/** One monitor's results over one period; `created` is ms since the epoch. */
export interface MonitorStatsRecord {
  created: number | string;
  res_min?: number;
  res_max?: number;
  total_count?: number;
  success_count?: number;
  res_sum?: number;
}

const KINDS = ['icmp', 'tcp', 'http', 'dns'] as const;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Microseconds to milliseconds; zero and missing mean no answer. */
function ms(micros: unknown): number | null {
  const value = num(micros);
  return value !== null && value > 0 ? value / 1000 : null;
}

export function isMonitorRecord(value: unknown): value is MonitorRecord {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.system === 'string' &&
    typeof v.target === 'string'
  );
}

export function kindOf(protocol: unknown, target: string): MonitorKind {
  const kind = KINDS.find((k) => k === protocol) ?? 'icmp';
  return kind === 'http' && /^https:\/\//i.test(target) ? 'https' : kind;
}

/** A just-created monitor has the same `updated` as `created` until its first result. */
const FIRST_RESULT_SLACK_MS = 1_000;

function statusOf(record: MonitorRecord, updatedAt: number | null): MonitorStatus {
  if (record.enabled === false) return 'paused';
  if (ms(record.res) !== null) return 'up';
  const createdAt = parseHubTime(record.created);
  if (updatedAt === null) return 'pending';
  if (createdAt !== null && updatedAt - createdAt < FIRST_RESULT_SLACK_MS) return 'pending';
  return 'down';
}

function certificateOf(value: MonitorRecord['certInfo']): MonitorCertificate | null {
  const cert = obj(value);
  const expiresAt = num(cert?.expires);
  if (!cert || expiresAt === null || expiresAt <= 0) return null;
  return { expiresAt, issuer: str(cert.issuer) };
}

export function toMonitor(record: MonitorRecord): NetworkMonitor {
  const kind = kindOf(record.protocol, record.target);
  const port = num(record.port);
  const updatedAt = parseHubTime(record.updated);
  return {
    id: record.id,
    systemId: record.system,
    name: str(record.name),
    target: record.target,
    kind,
    port: kind === 'tcp' && port !== null && port > 0 ? port : null,
    dnsServer: kind === 'dns' ? str(record.server) : null,
    skipsTlsCheck: record.skipTlsVerify === true,
    status: statusOf(record, updatedAt),
    intervalSeconds: num(record.interval),
    responseMs: ms(record.res),
    averageResponse1hMs: ms(record.resAvg1h),
    minResponse1hMs: ms(record.resMin1h),
    maxResponse1hMs: ms(record.resMax1h),
    loss1hPercent: num(record.loss1h),
    certificate: certificateOf(record.certInfo),
    updatedAt,
  };
}

/** A monitor value as saved earlier; guards against old or damaged saved data. */
export function isMonitor(value: unknown): value is NetworkMonitor {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.systemId === 'string' &&
    typeof v.target === 'string' &&
    typeof v.kind === 'string' &&
    typeof v.status === 'string'
  );
}

/**
 * The target as it may be saved: a URL target can carry a password (`user:pass@host`) or a
 * token in its query, so saved data keeps only its scheme, host and path.
 *
 * Like Go's `url.Parse`, which the agent uses, the authority ends at the first `/`, `?` or `#`
 * and its userinfo at the last `@` in it; a password may itself hold `@`. When an `@` is left
 * anywhere else, or the target is not a URL, where the userinfo ends is unclear: then nothing
 * before the last `@` is kept.
 *
 * The path is kept on purpose, so a saved monitor can still be told apart; every user of the
 * hub can read it there anyway.
 */
export function savedTarget(target: string): string {
  // Query and fragment go first, as in Go: an `@` inside them must never decide what is kept.
  // `[\s\S]`, not `.`: a line break in the target must not hide what follows it.
  const bare = target.replace(/[?#][\s\S]*$/, '');
  const url = /^([a-z][a-z0-9+.-]*:\/\/)([^/]*)([\s\S]*)$/i.exec(bare);
  if (url) {
    const [, scheme, authority = '', path = ''] = url;
    const host = authority.slice(authority.lastIndexOf('@') + 1);
    if (!path.includes('@')) return `${scheme}${host}${path}`;
  }
  return bare.slice(bare.lastIndexOf('@') + 1);
}

/** One monitor's history out of its network_monitor_stats records. */
export function toHistory(
  records: readonly MonitorStatsRecord[],
  loadedAt: number,
): MonitorHistory {
  const rows = records
    .map((r) => ({ time: parseHubTime(r.created), r }))
    .filter((row): row is { time: number; r: MonitorStatsRecord } => row.time !== null)
    .sort((a, b) => a.time - b.time);
  const history: MonitorHistory = {
    times: [],
    averageMs: [],
    minMs: [],
    maxMs: [],
    lossPercent: [],
    loadedAt,
  };
  for (const { time, r } of rows) {
    const total = num(r.total_count) ?? 0;
    const success = Math.min(num(r.success_count) ?? 0, total);
    const answered = success > 0;
    history.times.push(time);
    history.averageMs.push(answered ? (num(r.res_sum) ?? 0) / success / 1000 : null);
    history.minMs.push(answered ? (num(r.res_min) ?? 0) / 1000 : null);
    history.maxMs.push(answered ? (num(r.res_max) ?? 0) / 1000 : null);
    history.lossPercent.push(total > 0 ? ((total - success) / total) * 100 : null);
  }
  return history;
}
