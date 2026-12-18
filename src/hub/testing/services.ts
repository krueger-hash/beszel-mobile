/**
 * Test doubles of the services and updates modules for screen tests: state you set per system,
 * and requests that record their calls and answer what you tell them. `mockHubModule()` in
 * `@/hub/testing` includes them.
 *
 * ```ts
 * servicesDouble.set('system1', { loaded: true, data: [testService({ state: 'failed' })] });
 * servicesDouble.answers.fetchLogs = { ok: true, data: { available: false } };
 * updatesDouble.set('system1', { loaded: true, data: testPackageUpdates() });
 * ```
 */
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

import type { Services } from '../services';
import type { Service, ServiceDetails, ServiceLogs } from '../services-types';
import type { DetailResult, SystemDataState } from '../system-data';
import type { Updates } from '../updates';
import type { PackageUpdate, PackageUpdates } from '../updates-types';

const empty: SystemDataState<never> = {
  data: null,
  loaded: false,
  loading: false,
  dataTime: null,
  problem: null,
};

interface DataDouble<T> {
  set(systemId: string, state: Partial<SystemDataState<T>>): void;
  /** Systems a screen keeps loaded right now, with how many screens hold each. */
  active(): Readonly<Record<string, number>>;
  reloads: string[];
  hooks: {
    useData(systemId: string, active?: boolean): SystemDataState<T>;
    reload(systemId: string): Promise<void>;
  };
  reset(): void;
}

function createDataDouble<T>(): DataDouble<T> {
  const store = createStore<Record<string, SystemDataState<T>>>()(() => ({}));
  const held: Record<string, number> = {};
  const double: DataDouble<T> = {
    set(systemId, state) {
      store.setState((s) => ({ [systemId]: { ...(s[systemId] ?? empty), ...state } }));
    },
    active: () => ({ ...held }),
    reloads: [],
    hooks: {
      useData(systemId, active = true) {
        useEffect(() => {
          if (!active) return;
          held[systemId] = (held[systemId] ?? 0) + 1;
          return () => {
            held[systemId] = (held[systemId] ?? 1) - 1;
            if (held[systemId] === 0) delete held[systemId];
          };
        }, [systemId, active]);
        return useStore(store, (s) => s[systemId] ?? empty) as SystemDataState<T>;
      },
      async reload(systemId) {
        double.reloads.push(systemId);
      },
    },
    reset() {
      store.setState({}, true);
      double.reloads.length = 0;
      for (const id of Object.keys(held)) delete held[id];
    },
  };
  return double;
}

export function testService(overrides: Partial<Service> = {}): Service {
  return {
    name: 'nginx',
    systemId: 'system1',
    state: 'active',
    subState: 'running',
    cpuPercent: 1.5,
    cpuPeakPercent: 4,
    memoryBytes: 50 * 1024 * 1024,
    memoryPeakBytes: 70 * 1024 * 1024,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

export function testServiceDetails(overrides: Partial<ServiceDetails> = {}): ServiceDetails {
  return {
    description: 'A test service',
    loadState: 'loaded',
    unitFileState: 'enabled',
    unitFilePreset: null,
    unitFile: '/etc/systemd/system/test.service',
    activeState: 'active',
    subState: 'running',
    result: 'success',
    documentation: [],
    mainPid: 1234,
    execMainPid: null,
    tasks: 3,
    tasksLimit: null,
    cpuTimeSeconds: 12,
    memoryBytes: 50 * 1024 * 1024,
    memoryPeakBytes: null,
    memoryLimitBytes: null,
    restarts: 0,
    activeSince: null,
    activeExitedAt: null,
    inactiveSince: null,
    wants: [],
    requires: [],
    requiredBy: [],
    conflicts: [],
    before: [],
    after: [],
    triggers: [],
    triggeredBy: [],
    ...overrides,
  };
}

export function testPackageUpdate(overrides: Partial<PackageUpdate> = {}): PackageUpdate {
  return {
    name: 'curl',
    currentVersion: '7.88.1-10',
    newVersion: '7.88.1-11',
    security: false,
    ...overrides,
  };
}

export function testPackageUpdates(overrides: Partial<PackageUpdates> = {}): PackageUpdates {
  return {
    manager: 'apt',
    checkedAt: 1_700_000_000_000,
    securityKnown: true,
    packages: [testPackageUpdate()],
    ...overrides,
  };
}

export interface ServicesDoubleAnswers {
  fetchDetails: DetailResult<ServiceDetails>;
  fetchLogs: DetailResult<ServiceLogs>;
}

const defaultAnswers = (): ServicesDoubleAnswers => ({
  fetchDetails: { ok: true, data: testServiceDetails() },
  fetchLogs: { ok: true, data: { available: true, text: '', olderOmitted: false } },
});

export interface ServicesDouble {
  set(systemId: string, state: Partial<SystemDataState<readonly Service[]>>): void;
  active(): Readonly<Record<string, number>>;
  reloads: string[];
  answers: ServicesDoubleAnswers;
  calls: { action: 'fetchDetails' | 'fetchLogs'; args: unknown[] }[];
  api: Services;
  reset(): void;
}

function createServicesDouble(): ServicesDouble {
  const data = createDataDouble<readonly Service[]>();
  const double: ServicesDouble = {
    set: data.set,
    active: data.active,
    reloads: data.reloads,
    answers: defaultAnswers(),
    calls: [],
    api: {
      useServices: data.hooks.useData,
      reload: data.hooks.reload,
      async fetchDetails(...args) {
        double.calls.push({ action: 'fetchDetails', args });
        return double.answers.fetchDetails;
      },
      async fetchLogs(...args) {
        double.calls.push({ action: 'fetchLogs', args });
        return double.answers.fetchLogs;
      },
    },
    reset() {
      data.reset();
      double.answers = defaultAnswers();
      double.calls.length = 0;
    },
  };
  return double;
}

function createUpdatesDouble() {
  const data = createDataDouble<PackageUpdates>();
  return {
    set: data.set,
    active: data.active,
    reloads: data.reloads,
    api: { useUpdates: data.hooks.useData, reload: data.hooks.reload } satisfies Updates,
    reset: data.reset,
  };
}

export const servicesDouble = createServicesDouble();
export const updatesDouble = createUpdatesDouble();

/** The services and updates exports of `@/hub`, as doubles. */
export function mockServicesExports() {
  return { services: servicesDouble.api, updates: updatesDouble.api };
}
