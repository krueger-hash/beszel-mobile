/**
 * Test double of the containers module for screen tests: the real hooks over a store you
 * control, with requests that record their calls and answer what you tell them.
 *
 * ```ts
 * jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
 * import { containersDouble, testContainer } from '@/hub/testing';
 *
 * beforeEach(() => containersDouble.reset());
 * containersDouble.set({ loaded: true, containers: [testContainer({ health: 'unhealthy' })] });
 * ```
 */
import { createContainersHooks, createContainersStore, type Containers } from '../containers';
import type {
  Container,
  ContainerDetailResult,
  ContainerHistory,
  ContainerInfo,
  ContainerLogs,
  ContainersStatus,
} from '../containers-types';

export interface ContainersDoubleState extends ContainersStatus {
  containers: Container[];
}

export interface ContainersDoubleAnswers {
  fetchInfo: ContainerDetailResult<ContainerInfo>;
  fetchLogs: ContainerDetailResult<ContainerLogs>;
  loadHistory: ContainerDetailResult<ContainerHistory>;
}

export interface ContainersDouble {
  api: Containers;
  /** Replaces parts of the state; containers are given as a list. */
  set(state: Partial<ContainersDoubleState>): void;
  /** Changes one container in place, as a live update would. */
  update(id: string, patch: Partial<Container>): void;
  remove(id: string): void;
  answers: ContainersDoubleAnswers;
  calls: { action: keyof Containers; args: unknown[] }[];
  /** How many screens keep containers live right now. */
  liveCount(): number;
  reset(): void;
}

let counter = 0;

export function testContainer(overrides: Partial<Container> = {}): Container {
  const id = overrides.id ?? `c${String(++counter).padStart(11, '0')}`;
  return {
    id,
    systemId: 'system1',
    name: id,
    image: 'nginx:1.27',
    ports: null,
    stack: null,
    status: 'Up 3 days',
    state: 'running',
    health: 'none',
    cpuPercent: 1,
    memoryBytes: 64 * 1024 * 1024,
    networkBytesPerSecond: 2048,
    updateAvailable: false,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

export function testContainerInfo(overrides: Partial<ContainerInfo> = {}): ContainerInfo {
  return {
    fullId: 'abc123',
    createdAt: null,
    startedAt: null,
    state: 'running',
    exitCode: 0,
    restartCount: 0,
    oomKilled: false,
    healthStatus: null,
    failingStreak: null,
    command: null,
    workingDir: null,
    user: null,
    hostname: null,
    restartPolicy: null,
    networkMode: null,
    environment: [],
    labels: [],
    ports: [],
    networks: [],
    mounts: [],
    ...overrides,
  };
}

const emptyHistory = (): ContainerHistory => ({
  times: [],
  cpuPercent: [],
  memoryBytes: [],
  sentBytesPerSecond: [],
  receivedBytesPerSecond: [],
  loadedAt: 0,
});

const defaultAnswers = (): ContainersDoubleAnswers => ({
  fetchInfo: { ok: true, data: testContainerInfo() },
  fetchLogs: { ok: true, data: { text: '', olderOmitted: false } },
  loadHistory: { ok: true, data: emptyHistory() },
});

export function createContainersDouble(): ContainersDouble {
  const store = createContainersStore();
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
  const record = (action: keyof Containers, args: unknown[]) => double.calls.push({ action, args });

  const api: Containers = {
    ...createContainersHooks(store, acquire),
    async refresh() {
      record('refresh', []);
    },
    async fetchInfo(...args) {
      record('fetchInfo', args);
      return double.answers.fetchInfo;
    },
    async fetchLogs(...args) {
      record('fetchLogs', args);
      return double.answers.fetchLogs;
    },
    async loadHistory(...args) {
      record('loadHistory', args);
      return double.answers.loadHistory;
    },
  };

  const double: ContainersDouble = {
    api,
    answers: defaultAnswers(),
    calls: [],
    set({ containers, ...rest }) {
      store.setState(rest);
      if (containers) {
        store.setState({ containers: Object.fromEntries(containers.map((c) => [c.id, c])) });
      }
    },
    update(id, patch) {
      const current = store.getState().containers[id];
      if (!current) throw new Error(`No container ${id}`);
      store.setState((s) => ({ containers: { ...s.containers, [id]: { ...current, ...patch } } }));
    },
    remove(id) {
      store.setState((s) => {
        const next = { ...s.containers };
        delete next[id];
        return { containers: next };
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
export const containersDouble = createContainersDouble();
