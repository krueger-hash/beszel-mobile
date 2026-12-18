/**
 * Test double of the network monitors module for screen tests: the real hooks over a store you
 * control, with requests that record their calls and answer what you tell them.
 *
 * ```ts
 * jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
 * import { monitorsDouble, testMonitor } from '@/hub/testing';
 *
 * beforeEach(() => monitorsDouble.reset());
 * monitorsDouble.set({ loaded: true, monitors: [testMonitor({ status: 'down' })] });
 * ```
 */
import { createMonitorsHooks, createMonitorsStore, type Monitors } from '../monitors';
import type {
  MonitorHistory,
  MonitorResult,
  MonitorsStatus,
  NetworkMonitor,
} from '../monitors-types';

export interface MonitorsDoubleState extends MonitorsStatus {
  monitors: NetworkMonitor[];
}

export interface MonitorsDoubleAnswers {
  loadHistory: MonitorResult<MonitorHistory>;
}

export interface MonitorsDouble {
  api: Monitors;
  /** Replaces parts of the state; monitors are given as a list. */
  set(state: Partial<MonitorsDoubleState>): void;
  /** Changes one monitor in place, as a live update would. */
  update(id: string, patch: Partial<NetworkMonitor>): void;
  remove(id: string): void;
  answers: MonitorsDoubleAnswers;
  calls: { action: keyof Monitors; args: unknown[] }[];
  /** How many screens keep monitors live right now. */
  liveCount(): number;
  reset(): void;
}

let counter = 0;

export function testMonitor(overrides: Partial<NetworkMonitor> = {}): NetworkMonitor {
  const id = overrides.id ?? `m${++counter}`;
  return {
    id,
    systemId: 'system1',
    name: null,
    target: `host${counter}.example.com`,
    kind: 'icmp',
    port: null,
    dnsServer: null,
    skipsTlsCheck: false,
    status: 'up',
    intervalSeconds: 60,
    responseMs: 12,
    averageResponse1hMs: 11,
    minResponse1hMs: 9,
    maxResponse1hMs: 15,
    loss1hPercent: 0,
    certificate: null,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

export function testMonitorHistory(overrides: Partial<MonitorHistory> = {}): MonitorHistory {
  return {
    times: [],
    averageMs: [],
    minMs: [],
    maxMs: [],
    lossPercent: [],
    loadedAt: 0,
    ...overrides,
  };
}

const defaultAnswers = (): MonitorsDoubleAnswers => ({
  loadHistory: { ok: true, data: testMonitorHistory() },
});

export function createMonitorsDouble(): MonitorsDouble {
  const store = createMonitorsStore();
  const initial = store.getState();
  let live = 0;
  const acquire = () => {
    live++;
    let released = false;
    return () => {
      if (!released) live--;
      released = true;
    };
  };
  const record = (action: keyof Monitors, args: unknown[]) => double.calls.push({ action, args });

  const api: Monitors = {
    ...createMonitorsHooks(store, acquire),
    async refresh() {
      record('refresh', []);
    },
    async loadHistory(...args) {
      record('loadHistory', args);
      return double.answers.loadHistory;
    },
  };

  const double: MonitorsDouble = {
    api,
    answers: defaultAnswers(),
    calls: [],
    set({ monitors, ...rest }) {
      store.setState(rest);
      if (monitors) {
        store.setState({ monitors: Object.fromEntries(monitors.map((m) => [m.id, m])) });
      }
    },
    update(id, patch) {
      const current = store.getState().monitors[id];
      if (!current) throw new Error(`No monitor ${id}`);
      store.setState((s) => ({ monitors: { ...s.monitors, [id]: { ...current, ...patch } } }));
    },
    remove(id) {
      store.setState((s) => {
        const next = { ...s.monitors };
        delete next[id];
        return { monitors: next };
      });
    },
    liveCount: () => live,
    reset() {
      store.setState(initial, true);
      double.answers = defaultAnswers();
      double.calls.length = 0;
    },
  };
  return double;
}

/** One shared double for `jest.mock('@/hub', ...)`. */
export const monitorsDouble = createMonitorsDouble();
