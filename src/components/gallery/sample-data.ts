/** Made-up data for the component gallery. Deterministic, so screenshots compare. */
import type { RingMetric } from '../rings/ring-geometry';
import type { SystemSummaryProps } from '../system-summary';
import { timeRangeInfo, type TimeRange } from '../time-range';

/** A small seeded random generator (mulberry32). */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pointsPerRange: Record<TimeRange, number> = {
  '1m': 60,
  '1h': 60,
  '12h': 72,
  '24h': 72,
  '1w': 84,
  '30d': 90,
};

export interface SampleSeries {
  times: number[];
  cpu: (number | null)[];
  memory: (number | null)[];
  sent: (number | null)[];
  received: (number | null)[];
  diskRead: (number | null)[];
  diskWrite: (number | null)[];
  /** CPU with no records at first, a stretch of missing records and one lone record. */
  cpuWithGaps: (number | null)[];
  /** An idle system's CPU, well under 1 %. */
  idleCpu: (number | null)[];
  /** Temperatures in °C that stay far from zero. */
  temperature: (number | null)[];
  /** Memory of 20 containers in bytes, for a crowded readout. */
  containers: (number | null)[][];
}

const MB = 1024 ** 2;

export function sampleSeries(range: TimeRange, end: number, seed = 7): SampleSeries {
  const random = seeded(seed);
  const { expectedInterval } = timeRangeInfo[range];
  const count = pointsPerRange[range];
  const times = Array.from({ length: count }, (_, i) => end - (count - 1 - i) * expectedInterval);
  const walk = (base: number, spread: number, min: number, max: number) => {
    let value = base;
    return times.map(() => {
      value = Math.min(max, Math.max(min, value + (random() - 0.5) * spread));
      return value;
    });
  };
  const cpu = walk(45, 10, 30, 70).map((v, i) => (i === Math.floor(count * 0.7) ? 88 : v));
  const memory = walk(72, 1.5, 68, 76);
  const sent = walk(12 * MB, 8 * MB, 1 * MB, 40 * MB);
  const received = walk(30 * MB, 14 * MB, 2 * MB, 60 * MB);
  const diskRead = walk(3 * MB, 3 * MB, 0, 12 * MB);
  const diskWrite = walk(2 * MB, 2 * MB, 0, 8 * MB);
  const gapStart = Math.floor(count * 0.35);
  const lone = Math.floor(count * 0.55);
  const cpuWithGaps = cpu.map((v, i) =>
    i < 10 || (i >= gapStart && i < gapStart + 8) || i === lone - 1 || i === lone + 1 ? null : v,
  );
  const idleCpu = walk(0.4, 0.2, 0.05, 0.9);
  const temperature = walk(58, 1.5, 52, 64);
  const containers = Array.from({ length: 20 }, (_, c) =>
    walk((c + 1) * 40 * MB, 10 * MB, 5 * MB, 900 * MB),
  );
  return {
    times,
    cpu,
    memory,
    sent,
    received,
    diskRead,
    diskWrite,
    cpuWithGaps,
    idleCpu,
    temperature,
    containers,
  };
}

export const sampleSystems: SystemSummaryProps[] = [
  {
    id: 'pi-garage',
    name: 'pi-garage',
    status: 'down',
    statusText: 'Down for 12 min',
    values: null,
  },
  {
    id: 'nas-01',
    name: 'nas-01',
    status: 'up',
    statusText: 'Disk above 90%',
    values: { cpu: 34, memory: 61, disk: 91 },
    needsAttention: true,
    offending: ['disk'],
  },
  {
    id: 'pve-main',
    name: 'pve-main',
    status: 'up',
    statusText: '14 containers',
    values: { cpu: 47, memory: 72, disk: 58 },
  },
  {
    id: 'db-primary',
    name: 'db-primary',
    status: 'up',
    statusText: '3 containers',
    values: { cpu: 22, memory: 68, disk: 44 },
  },
  {
    id: 'web-fra-1',
    name: 'web-fra-1',
    status: 'up',
    statusText: '6 containers',
    values: { cpu: 0, memory: 100, disk: 3 },
  },
  {
    id: 'game-01',
    name: 'game-01',
    status: 'up',
    statusText: 'Saved 14 min ago',
    values: { cpu: 31, memory: 54, disk: 66 },
    stale: true,
  },
  {
    id: 'backup-02',
    name: 'backup-02',
    status: 'paused',
    statusText: 'Paused',
    values: null,
  },
  {
    id: 'edge-7',
    name: 'edge-7',
    status: 'pending',
    statusText: 'Waiting for first data',
    values: null,
  },
];

const names = ['web', 'db', 'cache', 'worker', 'edge', 'pve', 'nas', 'pi', 'build', 'mail'];

/** `count` systems with values that drift each tick, a few down or needing attention. */
export function liveSystems(count: number, tick: number): SystemSummaryProps[] {
  return Array.from({ length: count }, (_, i) => {
    const random = seeded(i * 7919 + tick);
    const base = seeded(i * 104729);
    const id = `${names[i % names.length]}-${String(Math.floor(i / names.length) + 1).padStart(2, '0')}`;
    if (i % 23 === 5) {
      return {
        id,
        name: id,
        status: 'down',
        statusText: `Down for ${3 + (i % 9)} min`,
        values: null,
      };
    }
    const values = {
      cpu: Math.round(Math.min(100, base() * 60 + random() * 25)),
      memory: Math.round(Math.min(100, 30 + base() * 50 + random() * 5)),
      disk: Math.round(20 + base() * 60),
    };
    const offending: RingMetric[] = i % 17 === 3 ? ['cpu'] : [];
    return {
      id,
      name: id,
      status: 'up',
      statusText: offending.length ? 'CPU above 80%' : `${Math.floor(base() * 20)} containers`,
      values: offending.length ? { ...values, cpu: 92 } : values,
      needsAttention: offending.length > 0,
      offending,
    };
  });
}
