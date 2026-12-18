import { act, render } from '@testing-library/react-native';

import { createHub, type HubCore } from './hub';
import type { SystemRecord } from './records';
import { createServices, servicesKey, type Services } from './services';
import type { Service } from './services-types';
import type { SystemDataState } from './system-data';
import { FakeNetwork, type FakeHub } from './testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from './testing/memory';
import type { TransportResponse } from './transport';
import { RETRY_BASE_MS, RETRY_MAX_MS } from './system-data';
import { createUpdates, updatesKey, type Updates } from './updates';
import type { PackageUpdates } from './updates-types';

const HOME = 'https://home.example.com';

const json = (status: number, data: unknown): TransportResponse => ({
  kind: 'response',
  status,
  data,
  text: JSON.stringify(data),
});

function system(id: string, info: Record<string, unknown> = {}): SystemRecord {
  return {
    id,
    name: id,
    host: '10.0.0.1',
    port: '45876',
    status: 'up',
    info: { cpu: 10, mp: 40, ...info },
  } as SystemRecord;
}

interface ServiceRow {
  system: string;
  name: string;
  state: number;
  sub: number;
  cpu?: number;
  memory?: number;
  updated: number;
  /** Not a field of the collection; stands in for anything secret a hub might add. */
  description?: string;
}

/** The systemd and package update routes of a 0.21.2 hub, which the shared fake does not know. */
class Routes {
  services: ServiceRow[] = [];
  details: unknown = { Description: 'Web server', ActiveState: 'active' };
  logs = '';
  updates: unknown = { manager: 'apt', securityKnown: true, packages: [] };
  /** Answer the detail routes as a hub without them: its web page with 404. */
  missingRoutes = false;
  agentFails = false;
  log: string[] = [];

  constructor(home: FakeHub) {
    home.routes.push((req, line) => {
      const query = req.query ?? {};
      if (line === 'GET /api/collections/systemd_services/records') {
        this.log.push(`list ${String(query.filter)}`);
        const id = /^system='([^']+)'$/.exec(String(query.filter))?.[1];
        const items = this.services
          .filter((s) => s.system === id)
          .map(({ system: _system, ...rest }) => rest);
        return json(200, { items });
      }
      const view = /^GET \/api\/collections\/systems\/records\/(.+)$/.exec(line);
      if (view) {
        const record = home.systems.get(decodeURIComponent(view[1]!));
        return record ? json(200, { info: record.info }) : json(404, { status: 404 });
      }
      const route = /^GET \/api\/beszel\/(systemd\/info|systemd\/logs|package-updates)$/.exec(line);
      if (!route) return null;
      this.log.push(`${route[1]} ${String(query.system)} ${String(query.service ?? '')}`);
      if (this.missingRoutes) return { kind: 'response', status: 404, data: null, text: '<html>' };
      if (this.agentFails)
        return json(500, { data: {}, message: 'Something went wrong.', status: 500 });
      if (route[1] === 'systemd/info') {
        if (query.service === 'gone')
          return json(404, {
            data: {},
            message: "The requested resource wasn't found.",
            status: 404,
          });
        return json(200, { details: this.details });
      }
      if (route[1] === 'systemd/logs') return json(200, { logs: this.logs });
      return json(200, this.updates);
    });
  }
}

function setup(storage = new MemoryStorage(), network = new FakeNetwork()) {
  const home = network.hubs.get(HOME) ?? network.addHub(HOME);
  if (home.users.size === 0) home.addUser({ email: 'me@example.com', password: 'secret' });
  const routes = new Routes(home);
  const hub = createHub({
    transport: network,
    storage,
    secrets: new MemorySecrets(),
    appState: new FakeAppState('active'),
    scheduleFrame(callback) {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => 'h1',
  });
  const deps = { core: hub, storage, now: () => Date.now() };
  return {
    hub,
    home,
    routes,
    storage,
    network,
    services: createServices(deps),
    updates: createUpdates(deps),
  };
}

async function settle(ms = 20) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function signIn(hub: HubCore, home: FakeHub) {
  hub.start();
  const result = await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
  if (result.status !== 'signedIn') throw new Error('sign-in failed');
  await settle();
  home.connectStreams();
  await settle();
}

/** Mounts a screen that uses a system's services; returns what it sees and how to close it. */
async function openServices(services: Services, systemId: string) {
  const seen = {} as { state: SystemDataState<readonly Service[]> };
  function Screen() {
    seen.state = services.useServices(systemId);
    return null;
  }
  const view = await render(<Screen />);
  await settle();
  return { seen, close: () => view.unmount() };
}

async function openUpdates(updates: Updates, systemId: string) {
  const seen = {} as { state: SystemDataState<PackageUpdates> };
  function Screen() {
    seen.state = updates.useUpdates(systemId);
    return null;
  }
  const view = await render(<Screen />);
  await settle();
  return { seen, close: () => view.unmount() };
}

/** Changes a system's record on the hub and pushes it as a live update. */
async function report(home: FakeHub, record: SystemRecord) {
  home.systems.set(record.id, record);
  home.emit('systems', 'update', record);
  await settle(100);
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('services', () => {
  it('lists the services of the newest report, with named states', async () => {
    const { hub, home, routes, services } = setup();
    home.addSystem(system('s1', { sv: [3, 1] }));
    const now = Date.now();
    routes.services = [
      { system: 's1', name: 'nginx', state: 0, sub: 1, cpu: 1.5, memory: 5000, updated: now },
      { system: 's1', name: 'backup', state: 2, sub: 3, cpu: 0, memory: 0, updated: now },
      { system: 's1', name: 'cron', state: 0, sub: 2, cpu: 0.1, updated: now - 1000 },
      // No longer reported: from a report long ago.
      { system: 's1', name: 'old', state: 0, sub: 1, updated: now - 30 * 60_000 },
      { system: 's2', name: 'other', state: 0, sub: 1, updated: now },
    ];
    await signIn(hub, home);
    const { seen } = await openServices(services, 's1');

    expect(seen.state).toMatchObject({ loaded: true, loading: false, problem: null });
    const byName = Object.fromEntries((seen.state.data ?? []).map((s) => [s.name, s]));
    expect(Object.keys(byName).sort()).toEqual(['backup', 'cron', 'nginx']);
    expect(byName.nginx).toMatchObject({
      systemId: 's1',
      state: 'active',
      subState: 'running',
      cpuPercent: 1.5,
      memoryBytes: 5000,
    });
    // CPU means nothing for a service that is not running; zero memory means not known.
    expect(byName.backup).toMatchObject({
      state: 'failed',
      subState: 'failed',
      cpuPercent: null,
      memoryBytes: null,
    });
    expect(byName.cron).toMatchObject({ subState: 'exited', cpuPercent: null });
  });

  it('saves the list and shows it with its age while the hub is unreachable', async () => {
    const storage = new MemoryStorage();
    const network = new FakeNetwork();
    const first = setup(storage, network);
    first.home.addSystem(system('s1', { sv: [1, 0] }));
    first.routes.services = [
      { system: 's1', name: 'nginx', state: 0, sub: 1, updated: Date.now() },
    ];
    await signIn(first.hub, first.home);
    const screen = await openServices(first.services, 's1');
    await screen.close();
    expect(storage.getString(servicesKey('h1', 's1'))).toContain('nginx');
    first.services.dispose();

    const second = setup(storage, network);
    second.home.reachable = false;
    second.hub.start();
    await settle();
    const { seen } = await openServices(second.services, 's1');
    expect(seen.state.data?.map((s) => s.name)).toEqual(['nginx']);
    expect(seen.state.loaded).toBe(false);
    expect(seen.state.dataTime).toEqual(expect.any(Number));
    expect(seen.state.problem).not.toBeNull();

    // Removing the hub removes what was saved for it.
    await act(() => second.hub.removeHub('h1'));
    expect(storage.getString(servicesKey('h1', 's1'))).toBeUndefined();
  });

  it('loads again when the system reports other service counts, not on every report', async () => {
    const { hub, home, routes, services } = setup();
    home.addSystem(system('s1', { sv: [1, 0] }));
    routes.services = [{ system: 's1', name: 'nginx', state: 0, sub: 1, updated: Date.now() }];
    await signIn(hub, home);
    const { seen } = await openServices(services, 's1');
    expect(routes.log).toHaveLength(1);

    await report(home, system('s1', { sv: [1, 0], cpu: 20 }));
    expect(routes.log).toHaveLength(1);

    routes.services = [{ system: 's1', name: 'nginx', state: 2, sub: 3, updated: Date.now() }];
    await report(home, system('s1', { sv: [1, 1] }));
    expect(routes.log).toHaveLength(2);
    expect(seen.state.data?.[0]?.state).toBe('failed');
  });

  it('fetches details and logs on demand and saves none of them', async () => {
    const { hub, home, routes, services, storage } = setup();
    home.addSystem(system('s1', { sv: [1, 0], jl: true }));
    await signIn(hub, home);
    routes.details = {
      Description: 'Backup with TOKEN=secret',
      ActiveState: 'failed',
      SubState: 'failed',
      Result: 'exit-code',
      MainPID: 0,
      ExecMainPID: 8325,
      TasksMax: 4915,
      MemoryLimit: null,
      MemoryCurrent: null,
      CPUUsageNSec: 2_500_000_000,
      NRestarts: 5,
      InactiveEnterTimestamp: 1_797_537_972_491_000,
      ActiveEnterTimestamp: 0,
      TriggeredBy: ['backup.timer'],
    };
    routes.logs = '\u001b[31mfailed\u001b[0m with secret\nagain';
    const ref = { systemId: 's1', name: 'backup sync@1' };
    // The list is saved: it must keep only the named values, never extra text.
    routes.services = [
      {
        system: 's1',
        name: 'backup sync@1',
        state: 2,
        sub: 3,
        updated: Date.now(),
        description: 'Backup with TOKEN=secret',
      },
    ];
    await openServices(services, 's1');
    expect(storage.getString(servicesKey('h1', 's1'))).toContain('backup sync@1');

    const details = await services.fetchDetails(ref);
    expect(details).toEqual({
      ok: true,
      data: expect.objectContaining({
        description: 'Backup with TOKEN=secret',
        activeState: 'failed',
        result: 'exit-code',
        mainPid: null,
        execMainPid: 8325,
        tasksLimit: 4915,
        memoryLimitBytes: 'unlimited',
        memoryBytes: null,
        cpuTimeSeconds: 2.5,
        restarts: 5,
        inactiveSince: 1_797_537_972_491,
        activeSince: null,
        triggeredBy: ['backup.timer'],
      }),
    });
    await expect(services.fetchLogs(ref)).resolves.toEqual({
      ok: true,
      data: { available: true, text: 'failed with secret\nagain', olderOmitted: false },
    });
    expect(routes.log.filter((l) => !l.startsWith('list'))).toEqual([
      'systemd/info s1 backup sync@1',
      'systemd/logs s1 backup sync@1',
    ]);
    for (const key of storage.getAllKeys()) expect(storage.getString(key)).not.toContain('secret');
  });

  it('tells logs the agent cannot read from a quiet service', async () => {
    const { hub, home, routes, services } = setup();
    home.addSystem(system('s1', { sv: [1, 0], jl: true }));
    home.addSystem(system('s2', { sv: [1, 0] }));
    await signIn(hub, home);
    routes.logs = '';
    await expect(services.fetchLogs({ systemId: 's1', name: 'nginx' })).resolves.toEqual({
      ok: true,
      data: { available: true, text: '', olderOmitted: false },
    });
    await expect(services.fetchLogs({ systemId: 's2', name: 'nginx' })).resolves.toEqual({
      ok: true,
      data: { available: false },
    });
  });

  it('says when details are not available', async () => {
    const { hub, home, routes, services } = setup();
    home.addSystem(system('s1', { sv: [1, 0] }));
    await signIn(hub, home);
    await expect(services.fetchDetails({ systemId: 's1', name: 'gone' })).resolves.toEqual({
      ok: false,
      problem: 'notFound',
    });
    routes.agentFails = true;
    await expect(services.fetchDetails({ systemId: 's1', name: 'nginx' })).resolves.toEqual({
      ok: false,
      problem: 'agentFailed',
    });
    routes.missingRoutes = true;
    await expect(services.fetchLogs({ systemId: 's1', name: 'nginx' })).resolves.toEqual({
      ok: false,
      problem: 'detailsUnavailable',
    });
  });
});

describe('retries and cleanup', () => {
  /** A system that reports every minute, and 20 others that report too. */
  async function busyHub() {
    const setupResult = setup();
    const { hub, home } = setupResult;
    home.addSystem(system('s1', { pu: [1, 0] }));
    for (let i = 0; i < 20; i++) home.addSystem(system(`o${i}`));
    await signIn(hub, home);
    const updateCalls = () =>
      setupResult.routes.log.filter((l) => l.startsWith('package-updates')).length;
    return { ...setupResult, updateCalls };
  }

  it('after a failure, retries on the system’s own reports with a growing wait', async () => {
    const { home, routes, updates, updateCalls } = await busyHub();
    routes.agentFails = true;
    const { seen } = await openUpdates(updates, 's1');
    expect(updateCalls()).toBe(1);
    expect(seen.state.problem).toBe('agentFailed');

    // Other systems report: nothing to do with s1.
    for (let i = 0; i < 20; i++) await report(home, system(`o${i}`, { cpu: 50 }));
    expect(updateCalls()).toBe(1);

    // s1 reports again before the first wait is over: still nothing.
    await report(home, system('s1', { pu: [1, 0], cpu: 11 }));
    expect(updateCalls()).toBe(1);

    await settle(RETRY_BASE_MS);
    await report(home, system('s1', { pu: [1, 0], cpu: 12 }));
    expect(updateCalls()).toBe(2);

    // The second wait is twice as long.
    await settle(RETRY_BASE_MS + 1000);
    await report(home, system('s1', { pu: [1, 0], cpu: 13 }));
    expect(updateCalls()).toBe(2);
    await settle(RETRY_BASE_MS);
    routes.agentFails = false;
    await report(home, system('s1', { pu: [1, 0], cpu: 14 }));
    expect(updateCalls()).toBe(3);
    expect(seen.state.problem).toBeNull();
  });

  it('retries at once when the hub comes back', async () => {
    const { hub, home, routes, updates, updateCalls } = await busyHub();
    routes.agentFails = true;
    await openUpdates(updates, 's1');
    expect(updateCalls()).toBe(1);
    routes.agentFails = false;
    home.dropStreams();
    await settle(100);
    expect(hub.getState().connection).not.toBe('live');
    home.connectStreams();
    await settle(5_000);
    home.connectStreams();
    await settle(100);
    expect(hub.getState().connection).toBe('live');
    expect(updateCalls()).toBe(2);
  });

  it('never retries by itself what a retry cannot fix', async () => {
    const { home, routes, updates, updateCalls } = await busyHub();
    routes.missingRoutes = true;
    const { seen } = await openUpdates(updates, 's1');
    expect(seen.state.problem).toBe('detailsUnavailable');
    await settle(RETRY_MAX_MS);
    await report(home, system('s1', { pu: [2, 0] }));
    expect(updateCalls()).toBe(1);
    // Asking again still works.
    routes.missingRoutes = false;
    await act(() => updates.reload('s1'));
    expect(updateCalls()).toBe(2);
  });

  it('removes saved data of systems the loaded hub no longer reports', async () => {
    const storage = new MemoryStorage();
    const network = new FakeNetwork();
    const first = setup(storage, network);
    first.home.addSystem(system('s1', { pu: [1, 0] }));
    first.home.addSystem(system('s2', { pu: [1, 0] }));
    first.routes.updates = { packages: [{ name: 'zsh', current: '5.9', available: '5.9.1' }] };
    await signIn(first.hub, first.home);
    await (await openUpdates(first.updates, 's1')).close();
    await (await openUpdates(first.updates, 's2')).close();
    expect(storage.getString(updatesKey('h1', 's2'))).toContain('zsh');

    // Deleted on the hub while connected.
    first.home.systems.delete('s2');
    first.home.emit('systems', 'delete', system('s2'));
    await settle(100);
    expect(storage.getString(updatesKey('h1', 's2'))).toBeUndefined();
    expect(storage.getString(updatesKey('h1', 's1'))).toContain('zsh');
  });

  it('keeps saved data while the hub cannot be reached, and removes it once the hub says the system is gone', async () => {
    const { hub, home, routes, updates, storage } = setup();
    home.addSystem(system('s1', { pu: [1, 0] }));
    home.addSystem(system('s2', { pu: [1, 0] }));
    routes.updates = { packages: [{ name: 'zsh', current: '5.9', available: '5.9.1' }] };
    await signIn(hub, home);
    await (await openUpdates(updates, 's2')).close();

    // Deleted on the hub while the app could not reach it: the old list still has s2.
    home.reachable = false;
    home.dropStreams();
    home.systems.delete('s2');
    await settle(60_000);
    expect(hub.getState().connection).not.toBe('live');
    expect(storage.getString(updatesKey('h1', 's2'))).toContain('zsh');

    home.reachable = true;
    hub.refresh();
    await settle(100);
    home.connectStreams();
    await settle(100);
    expect(hub.getState().connection).toBe('live');
    expect(storage.getString(updatesKey('h1', 's2'))).toBeUndefined();
  });
});

describe('updates', () => {
  it('lists pending updates, marking security ones only when the manager knows them', async () => {
    const { hub, home, routes, updates, storage } = setup();
    home.addSystem(system('s1', { pu: [2, 1] }));
    routes.updates = {
      manager: 'apt',
      checkedAt: 1_797_554_400,
      securityKnown: true,
      packages: [
        { name: 'nginx', current: '1.22.1-9', available: '1.22.1-9+deb12u1', security: true },
        { name: 'vim', available: '2:9.0.1378-2+deb12u1' },
      ],
    };
    await signIn(hub, home);
    const { seen } = await openUpdates(updates, 's1');
    expect(seen.state.data).toEqual({
      manager: 'apt',
      checkedAt: 1_797_554_400_000,
      securityKnown: true,
      packages: [
        {
          name: 'nginx',
          currentVersion: '1.22.1-9',
          newVersion: '1.22.1-9+deb12u1',
          security: true,
        },
        { name: 'vim', currentVersion: null, newVersion: '2:9.0.1378-2+deb12u1', security: false },
      ],
    });
    expect(storage.getString(updatesKey('h1', 's1'))).toContain('nginx');

    routes.updates = {
      securityKnown: false,
      packages: [{ name: 'zsh', current: '5.9', available: '5.9.1', security: true }],
    };
    await report(home, system('s1', { pu: [1] }));
    expect(seen.state.data).toMatchObject({
      manager: null,
      checkedAt: null,
      securityKnown: false,
      packages: [{ name: 'zsh', security: false }],
    });
  });

  it('keeps the last list when a reload fails, and says why', async () => {
    const { hub, home, routes, updates } = setup();
    home.addSystem(system('s1', { pu: [1, 0] }));
    routes.updates = { packages: [{ name: 'zsh', current: '5.9', available: '5.9.1' }] };
    await signIn(hub, home);
    const { seen } = await openUpdates(updates, 's1');
    routes.agentFails = true;
    await act(() => updates.reload('s1'));
    expect(seen.state).toMatchObject({ loaded: true, problem: 'agentFailed' });
    expect(seen.state.data?.packages).toHaveLength(1);
  });
});
