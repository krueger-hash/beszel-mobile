/** How disks and storage pools read: their tone, their order and their values in words. */
import { formatBytes, formatBytesOf, formatNumber, formatTemperature } from '@/components/format';
import type { CardTone } from '@/components/card';
import type { Disk, DiskAttribute, PoolDevice, StoragePool } from '@/hub';

import { text } from './text';

const rank: Record<CardTone, number> = { down: 0, attention: 1, normal: 2 };

/** As the web dashboard colours its status badge: only a passed disk is fine. */
export function diskTone(disk: Disk): CardTone {
  if (disk.status === 'failed') return 'down';
  if (disk.status === 'passed') return 'normal';
  return 'attention';
}

export function deviceHasErrors(device: PoolDevice): boolean {
  return device.readErrors > 0 || device.writeErrors > 0 || device.checksumErrors > 0;
}

/**
 * As the web dashboard colours its health badge: an online pool whose devices counted errors
 * (such as repaired checksum errors) needs attention too.
 */
export function poolTone(pool: Pick<StoragePool, 'health' | 'devices'>): CardTone {
  switch (pool.health) {
    case 'faulted':
    case 'offline':
    case 'unavailable':
    case 'removed':
    case 'suspended':
      return 'down';
    case 'degraded':
      return 'attention';
    case 'online':
      return pool.devices.some(deviceHasErrors) ? 'attention' : 'normal';
    default:
      return 'normal';
  }
}

export function deviceTone(device: PoolDevice): CardTone {
  return poolTone({ health: device.health, devices: [device] });
}

function troubleFirst<T extends { name: string; id: string }>(
  items: readonly T[],
  tone: (item: T) => CardTone,
): T[] {
  return [...items].sort(
    (a, b) =>
      rank[tone(a)] - rank[tone(b)] || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

/** Failed disks first, then those needing attention, each by name. */
export const orderDisks = (disks: readonly Disk[]) => troubleFirst(disks, diskTone);
/** Faulted pools first, then degraded ones, each by name. */
export const orderPools = (pools: readonly StoragePool[]) => troubleFirst(pools, poolTone);

export function diskStatusWords(disk: Disk): string {
  return text.diskStatus[disk.status];
}

export function poolHealthWords(pool: StoragePool): string {
  if (pool.health === 'online' && pool.devices.some(deviceHasErrors)) return text.onlineWithErrors;
  return text.poolHealth[pool.health];
}

/** Capacity, temperature and type, as one short line. */
export function diskSummary(disk: Disk): string {
  return [
    disk.capacityBytes === null ? null : formatBytes(disk.capacityBytes),
    disk.temperatureCelsius === null ? null : formatTemperature(disk.temperatureCelsius),
    disk.model,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function poolUsage(pool: StoragePool): string | null {
  if (pool.sizeBytes === null) return null;
  const words = text.usedOf(formatBytesOf(pool.usedBytes ?? 0, pool.sizeBytes));
  return pool.raw ? `${words} (${text.raw})` : words;
}

/** Usage and scrub, as one short line. */
export function poolSummary(pool: StoragePool): string {
  return [
    text.poolKind[pool.kind],
    poolUsage(pool),
    pool.scrub ? text.scrubShort(pool.scrub.state) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function powerOnWords(hours: number): string {
  const days = Math.floor(hours / 24);
  return text.powerOn(formatNumber(hours), text.days(days, formatNumber(days)));
}

/** NVMe counts data in units of 1000 × 512 bytes. */
const DATA_UNIT = 512_000;

/** The raw value as the web dashboard shows it. */
export function attributeValue(attribute: DiskAttribute): string {
  if (attribute.rawText) return attribute.rawText;
  if (attribute.rawValue === null) return '–';
  if (attribute.name === 'DataUnitsWritten' || attribute.name === 'DataUnitsRead') {
    return formatBytes(attribute.rawValue * DATA_UNIT);
  }
  return formatNumber(attribute.rawValue);
}

export function failingAttributes(disk: Disk): DiskAttribute[] {
  return disk.attributes.filter((a) => a.whenFailed !== null);
}
