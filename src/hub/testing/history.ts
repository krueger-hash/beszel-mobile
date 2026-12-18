/**
 * Test double of the chart history for screen tests: histories you set, and a record of
 * what is watched. Use it with the hub double:
 *
 * ```ts
 * jest.mock('@/hub', () => ({
 *   ...jest.requireActual('@/hub/testing').mockHubModule(),
 *   history: jest.requireActual('@/hub/testing/history').historyDouble.history,
 * }));
 * import { historyDouble, testStatsPoint } from '@/hub/testing/history';
 *
 * beforeEach(() => historyDouble.reset());
 * historyDouble.set('a', '1h', { status: 'ready', stats: [testStatsPoint({ time })] });
 * ```
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { emptyHistory, type History, type SystemHistory } from '../history';
import type { ContainerPoint, HistoryRange, StatsPoint } from '../history-records';

export interface WatchRecord {
  systemId: string;
  range: HistoryRange;
  active: boolean;
  stopped: boolean;
}

export interface HistoryDouble {
  history: History;
  /** Sets the history of a system and range, notifying watchers. */
  set(systemId: string, range: HistoryRange, history: Partial<Omit<SystemHistory, 'range'>>): void;
  /** Every watch so far, with its current state. */
  watches: WatchRecord[];
  /** Watches that are running and active. */
  activeWatches(): WatchRecord[];
  reset(): void;
}

export function testStatsPoint(overrides: Partial<StatsPoint> & { time: number }): StatsPoint {
  return {
    cpuPercent: 20,
    cpuStates: null,
    cpuCorePercents: null,
    loadAverage: null,
    memoryPercent: 50,
    memory: { totalBytes: 8 * 1024 ** 3, usedBytes: 4 * 1024 ** 3, cacheBytes: 0, zfsArcBytes: 0 },
    swap: null,
    disk: { totalBytes: 100 * 1024 ** 3, usedBytes: 40 * 1024 ** 3, percent: 40 },
    diskIo: { readBytesPerSecond: 1000, writeBytesPerSecond: 2000 },
    network: { sentBytesPerSecond: 3000, receivedBytesPerSecond: 4000 },
    temperatures: null,
    fanRpms: null,
    extraDisks: null,
    gpus: null,
    batteryPercent: null,
    batteryPercents: null,
    ...overrides,
  };
}

export function testContainerPoint(time: number, names: string[]): ContainerPoint {
  return {
    time,
    containers: Object.fromEntries(
      names.map((name) => [
        name,
        {
          cpuPercent: 1,
          memoryBytes: 100 * 1024 ** 2,
          sentBytesPerSecond: 100,
          receivedBytesPerSecond: 200,
        },
      ]),
    ),
  };
}

export function createHistoryDouble(): HistoryDouble {
  const data = new Map<string, SystemHistory>();
  const listeners = new Set<() => void>();
  const key = (systemId: string, range: HistoryRange) => `${systemId}|${range}`;
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  const history: History = {
    watch(systemId, range, onChange, options = {}) {
      const record: WatchRecord = {
        systemId,
        range,
        active: options.active ?? true,
        stopped: false,
      };
      double.watches.push(record);
      listeners.add(onChange);
      return {
        current: () => history.peek(systemId, range),
        setActive(active) {
          record.active = active;
        },
        stop() {
          record.stopped = true;
          listeners.delete(onChange);
        },
      };
    },
    peek: (systemId, range) => data.get(key(systemId, range)) ?? emptyHistory(range),
    useSystemHistory(systemId, range, options = {}) {
      const active = options.active ?? true;
      const activeRef = useRef(active);
      activeRef.current = active;
      const watchRef = useRef<ReturnType<History['watch']> | null>(null);
      const subscribe = useCallback(
        (onChange: () => void) => {
          const watch = history.watch(systemId, range, onChange, { active: activeRef.current });
          watchRef.current = watch;
          return () => watch.stop();
        },
        [systemId, range],
      );
      useEffect(() => {
        watchRef.current?.setActive(active);
      }, [active]);
      return useSyncExternalStore(subscribe, () => history.peek(systemId, range));
    },
    dispose() {
      listeners.clear();
    },
  };

  const double: HistoryDouble = {
    history,
    watches: [],
    set(systemId, range, patch) {
      data.set(key(systemId, range), { ...history.peek(systemId, range), ...patch, range });
      notify();
    },
    activeWatches: () => double.watches.filter((w) => w.active && !w.stopped),
    reset() {
      data.clear();
      double.watches.length = 0;
    },
  };
  return double;
}

/** One shared double for `jest.mock('@/hub', ...)`. */
export const historyDouble = createHistoryDouble();
