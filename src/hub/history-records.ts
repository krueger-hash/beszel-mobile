/**
 * Chart history: terse `system_stats` and `container_stats` records, and the realtime
 * `rt_metrics` message, mapped to named values. Field meanings: Beszel
 * `internal/site/src/types.d.ts` at 0.21.2. Older records keep some values in GB or MB
 * instead of bytes; the mapping falls back to those.
 */

/** How far back a chart reaches. Matches the time ranges of the web dashboard. */
export type HistoryRange = '1m' | '1h' | '12h' | '24h' | '1w' | '30d';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface RangeSpec {
  /** Record `type` the hub stores for this range; null for the live-only 1 minute range. */
  type: '1m' | '10m' | '20m' | '120m' | '480m' | null;
  /** Length of the range in ms. */
  span: number;
  /** Time between two records in ms. */
  interval: number;
  /** Most points kept: the range's records plus a few for late or early ones. */
  cap: number;
}

const spec = (type: RangeSpec['type'], span: number, interval: number): RangeSpec => ({
  type,
  span,
  interval,
  cap: Math.ceil(span / interval) + 4,
});

export const RANGE_SPECS: Record<HistoryRange, RangeSpec> = {
  '1m': spec(null, MINUTE, SECOND),
  '1h': spec('1m', HOUR, MINUTE),
  '12h': spec('10m', 12 * HOUR, 10 * MINUTE),
  '24h': spec('20m', DAY, 20 * MINUTE),
  '1w': spec('120m', 7 * DAY, 120 * MINUTE),
  '30d': spec('480m', 30 * DAY, 480 * MINUTE),
};

/** Share of CPU time per state, in percent. */
export interface CpuStates {
  user: number;
  system: number;
  ioWait: number;
  steal: number;
  idle: number;
  /** IRQ, soft IRQ and nice together; zero when the agent does not report them. */
  other: number;
}

export interface ExtraDiskPoint {
  totalBytes: number | null;
  usedBytes: number | null;
  readBytesPerSecond: number | null;
  writeBytesPerSecond: number | null;
}

export interface GpuPoint {
  name: string;
  usagePercent: number | null;
  memoryUsedBytes: number | null;
  memoryTotalBytes: number | null;
  powerWatts: number | null;
}

/** One system record of a time range, or one realtime message. */
export interface StatsPoint {
  /** ms since the epoch */
  time: number;
  cpuPercent: number | null;
  cpuStates: CpuStates | null;
  /** Usage of each core in percent. */
  cpuCorePercents: readonly number[] | null;
  /** 1, 5 and 15 minute load averages. */
  loadAverage: readonly [number, number, number] | null;
  memoryPercent: number | null;
  memory: {
    totalBytes: number;
    usedBytes: number;
    cacheBytes: number;
    zfsArcBytes: number;
  } | null;
  swap: { totalBytes: number; usedBytes: number } | null;
  disk: { totalBytes: number; usedBytes: number; percent: number | null } | null;
  diskIo: { readBytesPerSecond: number; writeBytesPerSecond: number } | null;
  network: { sentBytesPerSecond: number; receivedBytesPerSecond: number } | null;
  /** Celsius by sensor name. */
  temperatures: Readonly<Record<string, number>> | null;
  /** RPM by fan name. */
  fanRpms: Readonly<Record<string, number>> | null;
  extraDisks: Readonly<Record<string, ExtraDiskPoint>> | null;
  gpus: Readonly<Record<string, GpuPoint>> | null;
  batteryPercent: number | null;
  /** Charge by battery name, for systems with several batteries. */
  batteryPercents: Readonly<Record<string, number>> | null;
}

export interface ContainerUsage {
  cpuPercent: number | null;
  memoryBytes: number | null;
  sentBytesPerSecond: number | null;
  receivedBytesPerSecond: number | null;
}

/** Every container's usage at one time. */
export interface ContainerPoint {
  time: number;
  /** By container name. */
  containers: Readonly<Record<string, ContainerUsage>>;
}

// --- Terse hub shapes ---

interface ExtraFsRecord {
  d?: number;
  du?: number;
  rb?: number;
  wb?: number;
}

interface GpuRecord {
  n?: string;
  mu?: number;
  mt?: number;
  u?: number;
  p?: number;
}

/** `system_stats.stats` and the `stats` of a realtime message. */
export interface StatsRecord {
  cpu?: number;
  cpub?: number[];
  cpus?: number[];
  la?: number[];
  mem?: number[];
  swap?: number[];
  /** @deprecated GB, records before 0.21.1 */
  m?: number;
  /** @deprecated GB */
  mu?: number;
  mp?: number;
  /** @deprecated GB */
  mb?: number;
  /** @deprecated GB */
  mz?: number;
  /** @deprecated GB */
  s?: number;
  /** @deprecated GB */
  su?: number;
  /** GB */
  d?: number;
  /** GB */
  du?: number;
  dp?: number;
  dio?: number[];
  /** @deprecated MB/s */
  ns?: number;
  /** @deprecated MB/s */
  nr?: number;
  b?: number[];
  t?: Record<string, number>;
  f?: Record<string, number>;
  efs?: Record<string, ExtraFsRecord>;
  g?: Record<string, GpuRecord>;
  bat?: number[];
  bats?: Record<string, number>;
}

/** One container in `container_stats.stats` and in a realtime message. */
export interface ContainerStatsRecord {
  n?: string;
  c?: number;
  /** MB */
  m?: number;
  /** @deprecated MB/s */
  ns?: number;
  /** @deprecated MB/s */
  nr?: number;
  b?: number[];
}

/** Fields requested for history records. */
export const HISTORY_FIELDS = 'created,stats';

const KB = 1024;
const MB = KB * KB;
const GB = MB * KB;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bytesFrom(bytes: unknown, fallback: unknown, unit: number): number | null {
  const b = num(bytes);
  if (b !== null) return b;
  const f = num(fallback);
  return f === null ? null : f * unit;
}

function numberRecord(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object') return null;
  const result: Record<string, number> = {};
  let any = false;
  for (const [key, v] of Object.entries(value)) {
    const n = num(v);
    if (n === null) continue;
    result[key] = n;
    any = true;
  }
  return any ? result : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** PocketBase dates such as `2026-12-17 08:10:00.200Z`; numbers are already ms. */
export function parseHubTime(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value === '') return null;
  const time = Date.parse(value.includes('T') ? value : value.replace(' ', 'T'));
  return Number.isNaN(time) ? null : time;
}

/** The PocketBase date format for filters: UTC, to the second. */
export function formatHubTime(time: number): string {
  return new Date(time).toISOString().slice(0, 19).replace('T', ' ');
}

function cpuStates(value: unknown): CpuStates | null {
  if (!Array.isArray(value) || value.length < 5) return null;
  const v = value.map((x) => num(x) ?? 0);
  return {
    user: v[0]!,
    system: v[1]!,
    ioWait: v[2]!,
    steal: v[3]!,
    idle: v[4]!,
    other: (v[5] ?? 0) + (v[6] ?? 0) + (v[7] ?? 0),
  };
}

function extraDisks(value: unknown): Record<string, ExtraDiskPoint> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, ExtraDiskPoint> = {};
  let any = false;
  for (const [name, fs] of Object.entries(value)) {
    if (!isRecord(fs)) continue;
    const total = num(fs.d);
    const used = num(fs.du);
    result[name] = {
      totalBytes: total === null ? null : total * GB,
      usedBytes: used === null ? null : used * GB,
      readBytesPerSecond: num(fs.rb),
      writeBytesPerSecond: num(fs.wb),
    };
    any = true;
  }
  return any ? result : null;
}

function gpus(value: unknown): Record<string, GpuPoint> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, GpuPoint> = {};
  let any = false;
  for (const [id, gpu] of Object.entries(value)) {
    if (!isRecord(gpu)) continue;
    const used = num(gpu.mu);
    const total = num(gpu.mt);
    result[id] = {
      name: typeof gpu.n === 'string' && gpu.n !== '' ? gpu.n : id,
      usagePercent: num(gpu.u),
      memoryUsedBytes: used === null ? null : used * MB,
      memoryTotalBytes: total === null || total <= 0 ? null : total * MB,
      powerWatts: num(gpu.p),
    };
    any = true;
  }
  return any ? result : null;
}

function triple(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const [a, b, c] = value.map(num);
  return a == null || b == null || c == null ? null : [a, b, c];
}

/** Maps one stats record; null when it is not a stats object at all. */
export function toStatsPoint(time: number, stats: unknown): StatsPoint | null {
  if (!isRecord(stats)) return null;
  const s = stats as StatsRecord;
  const mem = Array.isArray(s.mem) ? s.mem : [];
  const memTotal = bytesFrom(mem[0], s.m, GB);
  const memUsed = bytesFrom(mem[1], s.mu, GB);
  const swap = Array.isArray(s.swap) ? s.swap : [];
  const swapTotal = bytesFrom(swap[0], s.s, GB);
  const swapUsed = bytesFrom(swap[1], s.su, GB);
  const diskTotal = num(s.d);
  const diskUsed = num(s.du);
  const dio = Array.isArray(s.dio) ? s.dio : [];
  const read = num(dio[0]);
  const write = num(dio[1]);
  const b = Array.isArray(s.b) ? s.b : [];
  const sent = bytesFrom(b[0], s.ns, MB);
  const received = bytesFrom(b[1], s.nr, MB);
  const cores = Array.isArray(s.cpus) ? s.cpus.map((v) => num(v) ?? 0) : null;
  const battery = Array.isArray(s.bat) ? num(s.bat[0]) : null;
  return {
    time,
    cpuPercent: num(s.cpu),
    cpuStates: cpuStates(s.cpub),
    cpuCorePercents: cores && cores.length > 0 ? cores : null,
    loadAverage: triple(s.la),
    memoryPercent: num(s.mp),
    memory:
      memTotal === null || memUsed === null
        ? null
        : {
            totalBytes: memTotal,
            usedBytes: memUsed,
            cacheBytes: bytesFrom(mem[2], s.mb, GB) ?? 0,
            zfsArcBytes: bytesFrom(mem[3], s.mz, GB) ?? 0,
          },
    swap:
      swapTotal === null || swapUsed === null || swapTotal <= 0
        ? null
        : { totalBytes: swapTotal, usedBytes: swapUsed },
    disk:
      diskTotal === null || diskUsed === null
        ? null
        : { totalBytes: diskTotal * GB, usedBytes: diskUsed * GB, percent: num(s.dp) },
    diskIo:
      read === null || write === null
        ? null
        : { readBytesPerSecond: read, writeBytesPerSecond: write },
    network:
      sent === null || received === null
        ? null
        : { sentBytesPerSecond: sent, receivedBytesPerSecond: received },
    temperatures: numberRecord(s.t),
    fanRpms: numberRecord(s.f),
    extraDisks: extraDisks(s.efs),
    gpus: gpus(s.g),
    batteryPercent: battery,
    batteryPercents: numberRecord(s.bats),
  };
}

/** Maps the container list of one record; null when it is not a list. */
export function toContainerPoint(time: number, stats: unknown): ContainerPoint | null {
  if (!Array.isArray(stats)) return null;
  const containers: Record<string, ContainerUsage> = {};
  for (const item of stats) {
    if (!isRecord(item) || typeof item.n !== 'string' || item.n === '') continue;
    const c = item as ContainerStatsRecord;
    const b = Array.isArray(c.b) ? c.b : [];
    containers[item.n] = {
      cpuPercent: num(c.c),
      memoryBytes: bytesFrom(undefined, c.m, MB),
      sentBytesPerSecond: bytesFrom(b[0], c.ns, MB),
      receivedBytesPerSecond: bytesFrom(b[1], c.nr, MB),
    };
  }
  return { time, containers };
}

/** A `system_stats` or `container_stats` record as the hub lists it. */
export interface HistoryRecord {
  created?: unknown;
  stats?: unknown;
}

export function mapStatsRecords(records: readonly HistoryRecord[]): StatsPoint[] {
  const points: StatsPoint[] = [];
  for (const record of records) {
    const time = parseHubTime(record?.created);
    if (time === null) continue;
    const point = toStatsPoint(time, record.stats);
    if (point) points.push(point);
  }
  return points;
}

export function mapContainerRecords(records: readonly HistoryRecord[]): ContainerPoint[] {
  const points: ContainerPoint[] = [];
  for (const record of records) {
    const time = parseHubTime(record?.created);
    if (time === null) continue;
    const point = toContainerPoint(time, record.stats);
    if (point) points.push(point);
  }
  return points;
}

/**
 * Adds new points to old ones for a range ending at `now`: sorted by time, one point per time
 * (the newer copy wins), nothing older than the range, and at most the range's cap.
 */
export function mergePoints<T extends { time: number }>(
  old: readonly T[],
  incoming: readonly T[],
  range: HistoryRange,
  now: number,
): T[] {
  const { span, cap } = RANGE_SPECS[range];
  const start = now - span;
  const byTime = new Map<number, T>();
  for (const point of old) if (point.time >= start) byTime.set(point.time, point);
  for (const point of incoming) if (point.time >= start) byTime.set(point.time, point);
  const merged = [...byTime.values()].sort((a, b) => a.time - b.time);
  return merged.length > cap ? merged.slice(merged.length - cap) : merged;
}
