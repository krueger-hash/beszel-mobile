/**
 * Test double of the disks and storage pools for screen tests: data you set per system, and a
 * record of which systems are watched. No network.
 *
 * ```ts
 * jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
 * import { storageHealthDouble, testDisk, testPool } from '@/hub/testing';
 *
 * beforeEach(() => storageHealthDouble.reset());
 * storageHealthDouble.set('nas', { status: 'ready', disks: [testDisk({ status: 'failed' })] });
 * ```
 */
import { useEffect, useSyncExternalStore } from 'react';

import { EMPTY_STORAGE, type StorageHealth } from '../storage-health';
import type { Disk, DiskAttribute, StoragePool, SystemStorage } from '../storage-health-types';

export interface StorageHealthDouble {
  api: StorageHealth;
  /** Sets what a system shows, notifying screens that show it. */
  set(systemId: string, storage: Partial<SystemStorage>): void;
  /** Systems shown by a mounted screen right now, and whether each is active. */
  watching(): { systemId: string; active: boolean }[];
  reset(): void;
}

let counter = 0;

export function testDiskAttribute(overrides: Partial<DiskAttribute> = {}): DiskAttribute {
  return {
    id: 5,
    name: 'Reallocated_Sector_Ct',
    rawValue: 0,
    rawText: null,
    normalized: 100,
    worst: 100,
    threshold: 10,
    whenFailed: null,
    ...overrides,
  };
}

export function testDisk(overrides: Partial<Disk> = {}): Disk {
  const id = overrides.id ?? `disk${++counter}`;
  return {
    id,
    systemId: 'system1',
    name: `/dev/${id}`,
    model: 'WDC WD140EFGX',
    serial: 'ZLAC0B04',
    firmware: '81.00A81',
    capacityBytes: 14e12,
    temperatureCelsius: 38,
    powerOnHours: 21_877,
    powerCycles: 58,
    type: 'sat',
    status: 'passed',
    statusWord: 'PASSED',
    attributes: [testDiskAttribute()],
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

export function testPool(overrides: Partial<StoragePool> = {}): StoragePool {
  const id = overrides.id ?? `pool${++counter}`;
  return {
    id,
    systemId: 'system1',
    name: id,
    kind: 'zfs',
    health: 'online',
    healthWord: 'ONLINE',
    statusMessage: null,
    sizeBytes: 2e12,
    usedBytes: 8e11,
    freeBytes: 1.2e12,
    raw: false,
    scrub: null,
    devices: [],
    datasets: [],
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

export function createStorageHealthDouble(): StorageHealthDouble {
  let data = new Map<string, SystemStorage>();
  const listeners = new Set<() => void>();
  const watches = new Map<object, { systemId: string; active: boolean }>();
  const notify = () => listeners.forEach((l) => l());

  const api: StorageHealth = {
    useSystemStorage(systemId, options = {}) {
      const active = options.active ?? true;
      useEffect(() => {
        const token = {};
        watches.set(token, { systemId, active });
        return () => {
          watches.delete(token);
        };
      }, [systemId, active]);
      return useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => data.get(systemId) ?? EMPTY_STORAGE,
      );
    },
  };

  return {
    api,
    set(systemId, storage) {
      data = new Map(data);
      data.set(systemId, { ...(data.get(systemId) ?? EMPTY_STORAGE), ...storage });
      notify();
    },
    watching: () => [...watches.values()],
    reset() {
      data = new Map();
      watches.clear();
      notify();
    },
  };
}

/** One shared double for `jest.mock('@/hub', ...)`. */
export const storageHealthDouble = createStorageHealthDouble();
