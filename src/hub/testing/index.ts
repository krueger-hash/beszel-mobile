/**
 * Test double of the hub for screen tests: the real hooks over a store you control,
 * with actions that record their calls and answer what you tell them. No network.
 *
 * ```ts
 * jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
 * import { hubDouble, testSystem } from '@/hub/testing';
 *
 * beforeEach(() => hubDouble.reset());
 * it('shows a down system', async () => {
 *   hubDouble.set({ connection: 'live', systems: [testSystem({ name: 'nas', status: 'down' })] });
 *   ...
 * });
 * ```
 */
import { MINIMUM_HUB_VERSION } from '../address';
import { mockAlertsExports } from '../alerts/testing';
import type { Hub } from '../hub';
import { createHubHooks } from '../hooks';
import { orderSystemIds } from '../live-systems';
import { createHubStore } from '../store';
import { containersDouble } from './containers';
import { storageHealthDouble } from './storage-health';
import { monitorsDouble } from './monitors';
import { mockServicesExports } from './services';
import type {
  ActionResult,
  AddressCheck,
  ConnectionState,
  ResendCodeResult,
  SavedHub,
  SignInResult,
  System,
} from '../types';

export interface HubDoubleState {
  hubs: SavedHub[];
  activeHubId: string | null;
  connection: ConnectionState;
  dataTime: number | null;
  systems: System[];
}

/** What the double's actions answer. */
export interface HubDoubleAnswers {
  checkAddress: AddressCheck;
  signIn: SignInResult;
  submitCode: SignInResult;
  resendCode: ResendCodeResult;
  pauseSystem: ActionResult;
  resumeSystem: ActionResult;
}

export interface HubDouble {
  hub: Hub;
  /** Replaces parts of the state; systems are given as a list. */
  set(state: Partial<HubDoubleState>): void;
  /** Changes one system in place, as a live update would. */
  updateSystem(id: string, patch: Partial<System>): void;
  /** Answers for the next calls of each action. */
  answers: HubDoubleAnswers;
  /** Every call to an action, in order, with its arguments. */
  calls: { action: keyof Hub; args: unknown[] }[];
  reset(): void;
}

export function testSavedHub(overrides: Partial<SavedHub> = {}): SavedHub {
  return {
    id: 'hub1',
    url: 'https://beszel.example.com',
    label: 'beszel.example.com',
    insecure: false,
    email: 'me@example.com',
    userId: 'user1',
    role: 'admin',
    version: '0.21.2',
    signInRequired: false,
    ...overrides,
  };
}

let systemCounter = 0;

export function testSystem(
  overrides: Partial<Omit<System, 'usage'>> & { usage?: Partial<System['usage']> } = {},
): System {
  const id = overrides.id ?? `system${++systemCounter}`;
  const status = overrides.status ?? 'up';
  const activeAlertCount = overrides.activeAlertCount ?? 0;
  return {
    id,
    name: id,
    host: '10.0.0.1',
    port: '45876',
    activeAlertCount,
    temperatureCelsius: null,
    containers: null,
    services: null,
    packageUpdates: null,
    battery: null,
    uptimeSeconds: 3600,
    lastSeenAt: null,
    agentVersion: '0.21.2',
    hostname: null,
    kernel: null,
    os: 'linux',
    osName: null,
    cpuModel: null,
    cpuCores: null,
    cpuThreads: null,
    ...overrides,
    status,
    needsAttention: overrides.needsAttention ?? (status === 'up' && activeAlertCount > 0),
    usage: {
      cpuPercent: 10,
      memoryPercent: 40,
      diskPercent: 50,
      gpuPercent: null,
      bandwidthBytesPerSecond: 1024,
      loadAverage: null,
      ...overrides.usage,
    },
  };
}

const defaultAnswers = (): HubDoubleAnswers => ({
  checkAddress: { ok: true, url: 'https://beszel.example.com', insecure: false, version: '0.21.2' },
  signIn: { status: 'signedIn', hub: testSavedHub() },
  submitCode: { status: 'signedIn', hub: testSavedHub() },
  resendCode: { ok: false, problem: 'unexpected' },
  pauseSystem: { ok: true },
  resumeSystem: { ok: true },
});

export function createHubDouble(now: () => number = () => Date.now()): HubDouble {
  const store = createHubStore({
    hubs: [],
    activeHubId: null,
    connection: 'none',
    dataTime: null,
    systems: {},
    systemIds: [],
    alerts: [],
  });
  const initial = store.getState();

  const record = (action: keyof Hub, args: unknown[]) => double.calls.push({ action, args });
  const answer =
    <A extends keyof HubDoubleAnswers>(action: A) =>
    async (...args: unknown[]) => {
      record(action, args);
      return double.answers[action];
    };

  const setSystems = (list: readonly System[]) => {
    const systems = Object.fromEntries(list.map((s) => [s.id, s]));
    store.setState({ systems, systemIds: orderSystemIds(systems) });
  };

  const hub: Hub = {
    start: () => {
      record('start', []);
      return () => {};
    },
    checkAddress: answer('checkAddress') as Hub['checkAddress'],
    signIn: answer('signIn') as Hub['signIn'],
    submitCode: answer('submitCode') as Hub['submitCode'],
    resendCode: answer('resendCode') as Hub['resendCode'],
    switchHub: (hubId) => {
      record('switchHub', [hubId]);
      store.setState({ activeHubId: hubId });
    },
    removeHub: async (hubId) => {
      record('removeHub', [hubId]);
      store.setState((s) => ({
        hubs: s.hubs.filter((h) => h.id !== hubId),
        activeHubId: s.activeHubId === hubId ? null : s.activeHubId,
      }));
    },
    refresh: () => record('refresh', []),
    pauseSystem: answer('pauseSystem') as Hub['pauseSystem'],
    resumeSystem: answer('resumeSystem') as Hub['resumeSystem'],
    ...createHubHooks(store, now),
  };

  const double: HubDouble = {
    hub,
    answers: defaultAnswers(),
    calls: [],
    set(state) {
      const { systems, hubs, ...rest } = state;
      if (hubs) {
        store.setState({
          hubs,
          activeHubId: rest.activeHubId ?? store.getState().activeHubId ?? hubs[0]?.id ?? null,
        });
      }
      store.setState(rest);
      if (systems) setSystems(systems);
    },
    updateSystem(id, patch) {
      const current = store.getState().systems[id];
      if (!current) throw new Error(`No system ${id}`);
      setSystems(Object.values({ ...store.getState().systems, [id]: { ...current, ...patch } }));
    },
    reset() {
      store.setState(initial, true);
      double.answers = defaultAnswers();
      double.calls.length = 0;
    },
  };
  return double;
}

/** One shared double for `jest.mock('@/hub', ...)`. */
export const hubDouble = createHubDouble();

/** The `@/hub` module, with the shared double as `hub`. */
export function mockHubModule() {
  return {
    hub: hubDouble.hub,
    containers: containersDouble.api,
    storageHealth: storageHealthDouble.api,
    monitors: monitorsDouble.api,
    MINIMUM_HUB_VERSION,
    ...mockAlertsExports(),
    ...mockServicesExports(),
  };
}

export { containersDouble, testContainer, testContainerInfo } from './containers';
export { alertsDouble, testAlert, testHistoryEntry, testQuietHours } from '../alerts/testing';
export { storageHealthDouble, testDisk, testDiskAttribute, testPool } from './storage-health';
export { monitorsDouble, testMonitor, testMonitorHistory } from './monitors';
export {
  servicesDouble,
  testPackageUpdate,
  testPackageUpdates,
  testService,
  testServiceDetails,
  updatesDouble,
} from './services';
