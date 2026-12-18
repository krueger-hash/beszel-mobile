/** Public types of the storage health part of the hub module. Names follow GLOSSARY.md. */
import type { ActionProblem } from './types';

/**
 * A disk's own verdict on itself, from S.M.A.R.T.: `passed`, `warning` (eMMC wear or a degraded
 * mdraid array), `failed`, or `unknown` when the agent could not read it.
 */
export type DiskStatus = 'passed' | 'warning' | 'failed' | 'unknown';

export interface DiskAttribute {
  /** The ATA attribute number; null for NVMe and SCSI values, which have none. */
  id: number | null;
  name: string;
  /** The raw value as a number; null when the agent sent none. */
  rawValue: number | null;
  /** The raw value as smartctl wrote it, such as `7344 (253d 8h)`; null when it sent none. */
  rawText: string | null;
  /** The normalized value, worst value and failure threshold; null where the disk has none. */
  normalized: number | null;
  worst: number | null;
  threshold: number | null;
  /** smartctl's note when the attribute failed, such as `FAILING_NOW`; null while it has not. */
  whenFailed: string | null;
}

export interface Disk {
  id: string;
  systemId: string;
  /** The device, such as `/dev/sda`. */
  name: string;
  model: string | null;
  serial: string | null;
  firmware: string | null;
  capacityBytes: number | null;
  temperatureCelsius: number | null;
  powerOnHours: number | null;
  powerCycles: number | null;
  /** How smartctl talks to it, such as `nvme`, `sat` or `scsi`. */
  type: string | null;
  status: DiskStatus;
  /** The hub's own word for the status, such as `PASSED`. Not translated; null when empty. */
  statusWord: string | null;
  attributes: readonly DiskAttribute[];
  /** When the hub last stored data for this disk, in ms since the epoch. */
  updatedAt: number | null;
}

/** ZFS's word for the state of a pool or one of its devices. Btrfs pools use the same words. */
export type PoolHealth =
  | 'online'
  | 'degraded'
  | 'faulted'
  | 'offline'
  | 'unavailable'
  | 'removed'
  | 'suspended'
  | 'unknown';

export interface PoolDevice {
  /** A vdev such as `mirror-0` or `raidz2-0`, or a disk in it such as `sda`. */
  name: string;
  health: PoolHealth;
  /** ZFS's own word, such as `ONLINE`. Not translated; null when unknown. */
  healthWord: string | null;
  readErrors: number;
  writeErrors: number;
  checksumErrors: number;
}

export interface PoolDataset {
  name: string;
  usedBytes: number | null;
  availableBytes: number | null;
  mountpoint: string | null;
}

export interface PoolScrub {
  /** ZFS's word, such as `FINISHED` or `SCANNING`. Not translated. */
  state: string;
  /** While scanning a percentage, afterwards ZFS's summary line. */
  progress: string | null;
  errors: number;
}

export interface StoragePool {
  id: string;
  systemId: string;
  name: string;
  kind: 'zfs' | 'btrfs';
  health: PoolHealth;
  /** ZFS's own word, such as `DEGRADED`. Not translated; null when unknown. */
  healthWord: string | null;
  /** ZFS's advice when the pool has a problem, in English. Null otherwise. */
  statusMessage: string | null;
  sizeBytes: number | null;
  usedBytes: number | null;
  /** Null for raw pools, whose free space is unknown. */
  freeBytes: number | null;
  /** Sizes are physical device space; the usable capacity is unknown. */
  raw: boolean;
  scrub: PoolScrub | null;
  devices: readonly PoolDevice[];
  datasets: readonly PoolDataset[];
  /** When the hub last stored details of this pool, in ms since the epoch. */
  updatedAt: number | null;
}

/**
 * - `loading`: nothing known yet
 * - `saved`: data from an earlier visit, not yet confirmed by the hub in this session
 * - `ready`: loaded from the hub
 * - `failed`: the hub refused; `problem` says why. Saved data, if any, is still there.
 */
export type SystemStorageStatus = 'loading' | 'saved' | 'ready' | 'failed';

/** The disks and storage pools of one system. */
export interface SystemStorage {
  status: SystemStorageStatus;
  /** In the hub's order, by name. */
  disks: readonly Disk[];
  /** In the hub's order, by name. */
  pools: readonly StoragePool[];
  /** When the hub last confirmed this data, in ms since the epoch. */
  confirmedAt: number | null;
  problem: ActionProblem | null;
}
