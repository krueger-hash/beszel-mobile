/**
 * Turns the hub's terse systemd and package update answers into named values.
 * Record shapes: `SystemdRecord`, `SystemdServiceDetails` and `PackageUpdates` in Beszel's
 * `internal/site/src/types.d.ts` (0.21.2).
 */
import type { Service, ServiceDetails, ServiceState, ServiceSubState } from './services-types';
import type { PackageUpdate, PackageUpdates } from './updates-types';

export const SERVICE_FIELDS = 'name,state,sub,cpu,cpuPeak,memory,memPeak,updated';

/**
 * Services of one report share one `updated` time. The hub keeps rows of services that
 * disappeared until a cleanup removes them, so rows further than this from the newest are
 * dropped, as the web dashboard does.
 */
export const SNAPSHOT_SPREAD_MS = 70_000;

export interface ServiceRecord {
  name: string;
  /** Index into ServiceState order: active, inactive, failed, activating, deactivating, reloading. */
  state: number;
  /** Index into dead, running, exited, failed, unknown. */
  sub: number;
  cpu?: number;
  cpuPeak?: number;
  memory?: number;
  memPeak?: number;
  /** ms since the epoch. */
  updated?: number;
}

const STATES: readonly ServiceState[] = [
  'active',
  'inactive',
  'failed',
  'activating',
  'deactivating',
  'reloading',
];
const SUB_STATES: readonly ServiceSubState[] = ['dead', 'running', 'exited', 'failed', 'unknown'];

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s !== '') : [];
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function isServiceRecord(value: unknown): value is ServiceRecord {
  return isObject(value) && typeof value.name === 'string' && value.name !== '';
}

export function toService(record: ServiceRecord, systemId: string): Service {
  const subState = SUB_STATES[record.sub] ?? 'unknown';
  const running = subState === 'running';
  const positive = (v: unknown) => {
    const n = num(v);
    return n !== null && n > 0 ? n : null;
  };
  return {
    name: record.name,
    systemId,
    state: STATES[record.state] ?? 'inactive',
    subState,
    cpuPercent: running ? num(record.cpu) : null,
    cpuPeakPercent: running ? num(record.cpuPeak) : null,
    memoryBytes: positive(record.memory),
    memoryPeakBytes: positive(record.memPeak),
    updatedAt: num(record.updated),
  };
}

/** Keeps only the services of the newest report, one per name. */
export function latestServices(records: readonly unknown[], systemId: string): Service[] {
  const valid = records.filter(isServiceRecord);
  const newest = Math.max(0, ...valid.map((r) => num(r.updated) ?? 0));
  const byName = new Map<string, Service>();
  for (const record of valid) {
    const updated = num(record.updated) ?? 0;
    if (newest - updated >= SNAPSHOT_SPREAD_MS) continue;
    const prev = byName.get(record.name);
    if (!prev || (prev.updatedAt ?? 0) < updated)
      byName.set(record.name, toService(record, systemId));
  }
  return [...byName.values()];
}

export function isService(value: unknown): value is Service {
  return (
    isObject(value) &&
    typeof value.name === 'string' &&
    typeof value.systemId === 'string' &&
    STATES.includes(value.state as ServiceState) &&
    SUB_STATES.includes(value.subState as ServiceSubState)
  );
}

/** systemd times are microseconds since the epoch; 0 means never. */
const microsToMs = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n > 0 ? Math.round(n / 1000) : null;
};

/** Parses the `details` of `/api/beszel/systemd/info`. Null when it is not an object. */
export function parseServiceDetails(value: unknown): ServiceDetails | null {
  if (!isObject(value)) return null;
  const d = value;
  const mainPid = num(d.MainPID);
  const execMainPid = num(d.ExecMainPID);
  const tasksMax = num(d.TasksMax);
  const cpuNs = num(d.CPUUsageNSec);
  // The agent sends null for systemd's "infinity".
  const memoryLimit =
    d.MemoryLimit === null ? 'unlimited' : 'MemoryLimit' in d ? num(d.MemoryLimit) : null;
  return {
    description: str(d.Description),
    loadState: str(d.LoadState),
    unitFileState: str(d.UnitFileState),
    unitFilePreset: str(d.UnitFilePreset),
    unitFile: str(d.FragmentPath),
    activeState: str(d.ActiveState),
    subState: str(d.SubState),
    result: str(d.Result),
    documentation: strings(d.Documentation),
    mainPid: mainPid !== null && mainPid > 0 ? mainPid : null,
    execMainPid:
      execMainPid !== null && execMainPid > 0 && execMainPid !== mainPid ? execMainPid : null,
    tasks: num(d.TasksCurrent),
    tasksLimit: tasksMax !== null && tasksMax > 0 ? tasksMax : null,
    cpuTimeSeconds: cpuNs !== null && cpuNs > 0 ? cpuNs / 1e9 : null,
    memoryBytes: num(d.MemoryCurrent),
    memoryPeakBytes: num(d.MemoryPeak) || null,
    memoryLimitBytes: memoryLimit,
    restarts: num(d.NRestarts),
    activeSince: microsToMs(d.ActiveEnterTimestamp),
    activeExitedAt: microsToMs(d.ActiveExitTimestamp),
    inactiveSince: microsToMs(d.InactiveEnterTimestamp),
    wants: strings(d.Wants),
    requires: strings(d.Requires),
    requiredBy: strings(d.RequiredBy),
    conflicts: strings(d.Conflicts),
    before: strings(d.Before),
    after: strings(d.After),
    triggers: strings(d.Triggers),
    triggeredBy: strings(d.TriggeredBy),
  };
}

/** Parses `/api/beszel/package-updates`. Null when it is not the expected shape. */
export function parsePackageUpdates(value: unknown): PackageUpdates | null {
  if (!isObject(value)) return null;
  if (value.packages !== null && value.packages !== undefined && !Array.isArray(value.packages)) {
    return null;
  }
  const securityKnown = value.securityKnown === true;
  const packages: PackageUpdate[] = [];
  for (const p of (value.packages as unknown[] | null | undefined) ?? []) {
    if (!isObject(p) || typeof p.name !== 'string' || typeof p.available !== 'string') continue;
    packages.push({
      name: p.name,
      currentVersion: str(p.current),
      newVersion: p.available,
      security: securityKnown && p.security === true,
    });
  }
  const checkedAt = num(value.checkedAt);
  return {
    manager: str(value.manager),
    checkedAt: checkedAt !== null && checkedAt > 0 ? checkedAt * 1000 : null,
    securityKnown,
    packages,
  };
}

export function isPackageUpdates(value: unknown): value is PackageUpdates {
  return (
    isObject(value) &&
    typeof value.securityKnown === 'boolean' &&
    Array.isArray(value.packages) &&
    value.packages.every(
      (p) => isObject(p) && typeof p.name === 'string' && typeof p.newVersion === 'string',
    )
  );
}
