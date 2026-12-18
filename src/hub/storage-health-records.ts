/**
 * Terse `smart_devices` and `zfs_pools` records and their mapping to named values.
 * Field meanings: Beszel `internal/site/src/types.d.ts` and `internal/entities` at 0.21.2.
 */
import type {
  Disk,
  DiskAttribute,
  DiskStatus,
  PoolDataset,
  PoolDevice,
  PoolHealth,
  PoolScrub,
  StoragePool,
} from './storage-health-types';

/** Every field of a disk, attributes included: a system has few disks, and details need them. */
export const DISK_FIELDS =
  'id,system,name,model,state,capacity,temp,firmware,serial,type,hours,cycles,attributes,updated';
export const POOL_FIELDS =
  'id,system,name,display_name,health,status,size,alloc,free,raw,scrub,vdevs,datasets,details_updated,updated';

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Zero means "not reported" in these records: the agent leaves such fields out. */
function positive(value: unknown): number | null {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(obj).filter((v): v is Record<string, unknown> => v !== null)
    : [];
}

/** PocketBase dates look like `2026-12-17 21:05:21.493Z`. */
function time(value: unknown): number | null {
  const text = str(value);
  if (!text) return null;
  const parsed = Date.parse(text.replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> & {
  id: string;
  system: string;
  name: string;
} {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.system === 'string' &&
    typeof v.name === 'string'
  );
}

// --- Disks ---

export function diskStatus(word: string | null): DiskStatus {
  switch (word?.toUpperCase()) {
    case 'PASSED':
      return 'passed';
    case 'FAILED':
      return 'failed';
    case 'WARNING':
      return 'warning';
    default:
      return 'unknown';
  }
}

function toAttribute(record: Record<string, unknown>): DiskAttribute | null {
  const name = str(record.n);
  if (!name) return null;
  return {
    id: positive(record.id),
    name,
    rawValue: num(record.rv),
    rawText: str(record.rs),
    // The agent leaves out zeros, so a missing value may also be a real zero.
    normalized: num(record.v),
    worst: num(record.w),
    threshold: num(record.t),
    whenFailed: str(record.wf),
  };
}

/** A `smart_devices` record as a disk, or null when it is not one. */
export function toDisk(record: unknown): Disk | null {
  if (!isRecord(record)) return null;
  const statusWord = str(record.state);
  return {
    id: record.id,
    systemId: record.system,
    name: record.name,
    model: str(record.model),
    serial: str(record.serial),
    firmware: str(record.firmware),
    capacityBytes: positive(record.capacity),
    temperatureCelsius: positive(record.temp),
    powerOnHours: positive(record.hours),
    powerCycles: positive(record.cycles),
    type: str(record.type),
    status: diskStatus(statusWord),
    statusWord,
    attributes: list(record.attributes)
      .map(toAttribute)
      .filter((a): a is DiskAttribute => a !== null),
    updatedAt: time(record.updated),
  };
}

// --- Pools ---

const HEALTH: Record<string, PoolHealth> = {
  ONLINE: 'online',
  DEGRADED: 'degraded',
  FAULTED: 'faulted',
  OFFLINE: 'offline',
  UNAVAIL: 'unavailable',
  REMOVED: 'removed',
  SUSPENDED: 'suspended',
};

export function poolHealth(word: string | null): PoolHealth {
  return (word && HEALTH[word.toUpperCase()]) || 'unknown';
}

function count(value: unknown): number {
  return positive(value) ?? 0;
}

function toDevice(record: Record<string, unknown>): PoolDevice | null {
  const name = str(record.name);
  if (!name) return null;
  const healthWord = str(record.state);
  return {
    name,
    health: poolHealth(healthWord),
    healthWord,
    readErrors: count(record.readErrs),
    writeErrors: count(record.writeErrs),
    checksumErrors: count(record.checksumErrs),
  };
}

function toDataset(record: Record<string, unknown>): PoolDataset | null {
  const name = str(record.name);
  if (!name) return null;
  return {
    name,
    usedBytes: num(record.used),
    availableBytes: num(record.avail),
    mountpoint: str(record.mount),
  };
}

function toScrub(value: unknown): PoolScrub | null {
  const record = obj(value);
  const state = str(record?.state);
  if (!record || !state) return null;
  return { state, progress: str(record.progress), errors: count(record.errors) };
}

/** A `zfs_pools` record as a storage pool, or null when it is not one. */
export function toPool(record: unknown): StoragePool | null {
  if (!isRecord(record)) return null;
  const healthWord = str(record.health);
  const raw = record.raw === true;
  // Btrfs pools are keyed `b:<uuid>` and carry their label as the display name.
  const btrfs = record.name.startsWith('b:');
  return {
    id: record.id,
    systemId: record.system,
    name: str(record.display_name) ?? record.name,
    kind: btrfs ? 'btrfs' : 'zfs',
    health: poolHealth(healthWord),
    healthWord,
    statusMessage: str(record.status),
    sizeBytes: positive(record.size),
    usedBytes: positive(record.alloc),
    freeBytes: raw ? null : positive(record.free),
    raw,
    scrub: toScrub(record.scrub),
    devices: list(record.vdevs)
      .map(toDevice)
      .filter((d): d is PoolDevice => d !== null),
    datasets: list(record.datasets)
      .map(toDataset)
      .filter((d): d is PoolDataset => d !== null),
    updatedAt: time(record.details_updated) ?? time(record.updated),
  };
}

// --- Saved values ---

/** A disk as saved earlier; guards against old or damaged saved data. */
export function isDisk(value: unknown): value is Disk {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.systemId === 'string' &&
    typeof v.name === 'string' &&
    typeof v.status === 'string' &&
    Array.isArray(v.attributes)
  );
}

/** A storage pool as saved earlier; guards against old or damaged saved data. */
export function isPool(value: unknown): value is StoragePool {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.systemId === 'string' &&
    typeof v.name === 'string' &&
    typeof v.health === 'string' &&
    Array.isArray(v.devices) &&
    Array.isArray(v.datasets)
  );
}

export function byName<T extends { name: string; id: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
