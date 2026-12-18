/**
 * Terse hub records and their mapping to named values.
 * Field meanings: Beszel `internal/site/src/types.d.ts` at 0.21.2.
 */
import type { BatteryState, OperatingSystem, System, SystemStatus, UserRole } from './types';

/** Fields requested for systems, as the web dashboard does. */
export const SYSTEM_FIELDS = 'id,name,host,port,info,status';
export const ALERT_FIELDS = 'id,name,system,value,min,triggered';
export const DETAILS_FIELDS = 'id,system,hostname,kernel,cores,threads,cpu,os,os_name';

export interface SystemInfoRecord {
  /** Blank on 0.21.2 hubs, which keep it in system_details; kept as fallback. */
  h?: string;
  k?: string;
  cpu?: number;
  t?: number;
  c?: number;
  m?: string;
  la?: [number, number, number];
  /** @deprecated since agent 0.19: the hub keeps os in system_details */
  os?: number;
  u?: number;
  mp?: number;
  dp?: number;
  bat?: [number, number];
  /** @deprecated bandwidth in MB/s; `bb` holds bytes */
  b?: number;
  bb?: number;
  v?: string;
  g?: number;
  dt?: number;
  sv?: [number, number];
  /** Not sent by released hubs (0.21.2); newer hubs add it. */
  ls?: number;
  pu?: [number, number?, number?];
  /** Not sent by released hubs (0.21.2); newer hubs add it. */
  cn?: [number, number];
}

export interface SystemRecord {
  id: string;
  name: string;
  host?: string;
  port?: string;
  status?: string;
  info?: SystemInfoRecord | null;
}

/** Static facts about a system; on 0.21.2 hubs `systems.info` leaves these blank. */
export interface SystemDetailsRecord {
  id: string;
  system: string;
  hostname?: string;
  kernel?: string;
  cores?: number;
  threads?: number;
  cpu?: string;
  os?: number;
  os_name?: string;
}

export interface AlertRecord {
  id: string;
  name?: string;
  system: string;
  triggered?: boolean;
  /** Threshold in the alert's unit; 0 for alerts without one. */
  value?: number;
  /** Minutes the condition must hold; 0 for alerts that fire at once. */
  min?: number;
}

export interface UserRecord {
  id: string;
  email?: string;
  role?: string;
}

const STATUSES: readonly SystemStatus[] = ['up', 'down', 'paused', 'pending'];
const OPERATING_SYSTEMS: readonly OperatingSystem[] = ['linux', 'darwin', 'windows', 'freebsd'];
const BATTERY_STATES: readonly BatteryState[] = [
  'unknown',
  'empty',
  'full',
  'charging',
  'discharging',
  'idle',
];
const MEGABYTE = 1024 * 1024;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positive(value: unknown): number | null {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function pair(value: unknown): [number, number] | null {
  if (!Array.isArray(value)) return null;
  const a = num(value[0]);
  const b = num(value[1]);
  return a === null || b === null ? null : [a, b];
}

export function isSystemRecord(value: unknown): value is SystemRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SystemRecord).id === 'string' &&
    typeof (value as SystemRecord).name === 'string'
  );
}

export function isAlertRecord(value: unknown): value is AlertRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as AlertRecord).id === 'string' &&
    typeof (value as AlertRecord).system === 'string'
  );
}

export function isDetailsRecord(value: unknown): value is SystemDetailsRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SystemDetailsRecord).system === 'string'
  );
}

export function toRole(value: unknown): UserRole | null {
  return value === 'admin' || value === 'user' || value === 'readonly' ? value : null;
}

export function toSystem(
  record: SystemRecord,
  activeAlertCount: number,
  details?: SystemDetailsRecord,
): System {
  const info = record.info ?? {};
  const d = details ?? ({} as Partial<SystemDetailsRecord>);
  const status: SystemStatus = STATUSES.includes(record.status as SystemStatus)
    ? (record.status as SystemStatus)
    : 'pending';

  const bandwidthBytes = num(info.bb);
  const bandwidthMegabytes = num(info.b);
  const loadAverage =
    Array.isArray(info.la) && info.la.length === 3 && info.la.every((v) => num(v) !== null)
      ? ([info.la[0], info.la[1], info.la[2]] as const)
      : null;
  const containers = pair(info.cn);
  const services = pair(info.sv);
  const battery = pair(info.bat);
  const updatesTotal = Array.isArray(info.pu) ? num(info.pu[0]) : null;
  const lastSeen = num(info.ls);
  const uptime = num(info.u);
  const os = num(d.os) ?? num(info.os);

  return {
    id: record.id,
    name: record.name,
    host: record.host ?? '',
    port: record.port ?? '',
    status,
    needsAttention: status === 'up' && activeAlertCount > 0,
    activeAlertCount,
    usage: {
      cpuPercent: num(info.cpu),
      memoryPercent: num(info.mp),
      diskPercent: num(info.dp),
      gpuPercent: num(info.g),
      bandwidthBytesPerSecond:
        bandwidthBytes ?? (bandwidthMegabytes === null ? null : bandwidthMegabytes * MEGABYTE),
      loadAverage,
    },
    temperatureCelsius: num(info.dt),
    containers: containers ? { running: containers[0], withIssues: containers[1] } : null,
    services: services ? { total: services[0], failed: services[1] } : null,
    packageUpdates:
      updatesTotal === null
        ? null
        : { total: updatesTotal, security: Array.isArray(info.pu) ? num(info.pu[1]) : null },
    battery: battery
      ? { percent: battery[0], state: BATTERY_STATES[battery[1]] ?? 'unknown' }
      : null,
    uptimeSeconds: uptime === null || uptime <= 0 ? null : uptime,
    lastSeenAt: lastSeen === null || lastSeen <= 0 ? null : lastSeen * 1000,
    agentVersion: str(info.v),
    hostname: str(d.hostname) ?? str(info.h),
    kernel: str(d.kernel) ?? str(info.k),
    os: os === null ? null : (OPERATING_SYSTEMS[os] ?? null),
    osName: str(d.os_name),
    cpuModel: str(d.cpu) ?? str(info.m),
    cpuCores: positive(d.cores) ?? positive(info.c),
    cpuThreads: positive(d.threads) ?? positive(info.t),
  };
}
