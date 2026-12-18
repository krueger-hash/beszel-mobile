import { act, renderHook } from '@testing-library/react-native';

import { createHub, type HubCore } from '../hub';
import type { SystemRecord } from '../records';
import { FakeNetwork, type FakeHub } from '../testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from '../testing/memory';
import { installAlertRoutes, type FakeAlertData } from './fake-routes';
import { ALERTS_CACHE_DELAY_MS, HISTORY_PAGE_SIZE, createAlerts, type Alerts } from './live-alerts';
import type { TimeZone } from './quiet-hours';

const HOME = 'https://home.example.com';
const UTC: TimeZone = { offsetMinutes: () => 0 };

const system = (id: string, name = id): SystemRecord => ({
  id,
  name,
  host: '10.0.0.1',
  port: '45876',
  status: 'up',
  info: { cpu: 10, mp: 40, dp: 91 },
});

/** PocketBase's date format. */
const hubDate = (ms: number) => new Date(ms).toISOString().replace('T', ' ');
const T0 = Date.UTC(2026, 11, 17, 9, 0);

let ids = 0;

function setup(options: { storage?: MemoryStorage; network?: FakeNetwork } = {}) {
  const network = options.network ?? new FakeNetwork();
  const home = network.hubs.get(HOME) ?? network.addHub(HOME);
  let data = (home as FakeHub & { alertData?: FakeAlertData }).alertData;
  if (!data) {
    home.addUser({ email: 'me@example.com', password: 'secret' });
    home.addUser({ email: 'viewer@example.com', password: 'secret', role: 'readonly' });
    data = installAlertRoutes(home);
    (home as FakeHub & { alertData?: FakeAlertData }).alertData = data;
  }
  const storage = options.storage ?? new MemoryStorage();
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
    createId: () => `h${++ids}`,
  });
  const alerts = createAlerts(hub, { zone: UTC });
  return { hub, alerts, home, data, storage, network };
}

async function settle(ms = 20) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function connect(hub: HubCore, fake: FakeHub, email = 'me@example.com') {
  hub.start();
  const result = await act(() => hub.signIn({ address: fake.url, email, password: 'secret' }));
  if (result.status !== 'signedIn') throw new Error(JSON.stringify(result));
  await settle();
  fake.connectStreams();
  await settle();
  return result.hub;
}

/** Reads every alerts hook at once. */
async function watch(alerts: Alerts) {
  return renderHook(() => ({
    all: alerts.useAlerts(),
    active: alerts.useActiveAlerts(),
    history: alerts.useHistory(),
    quiet: alerts.useQuietHours(),
  }));
}

function addHistory(
  data: FakeAlertData,
  entry: {
    id: string;
    alert?: string;
    system: string;
    name: string;
    at: number;
    resolved?: number;
  },
  user = 'u1',
) {
  const record = {
    id: entry.id,
    user,
    alert_id: entry.alert ?? '',
    system: entry.system,
    name: entry.name,
    value: 80,
    created: hubDate(entry.at),
    resolved: entry.resolved ? hubDate(entry.resolved) : '',
  };
  data.history.set(record.id, record);
  return record;
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 + 30 * 60_000 });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('alerts and history', () => {
  it('shares the alerts the systems feed loads and joins them with their history', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('nas', 'nas-01'));
    home.addSystem(system('pi', 'pi-garage'));
    home.alerts.set('d', {
      id: 'd',
      user: 'u1',
      system: 'nas',
      name: 'Disk',
      triggered: true,
      value: 90,
      min: 10,
    });
    home.alerts.set('s', {
      id: 's',
      user: 'u1',
      system: 'pi',
      name: 'Status',
      triggered: true,
      value: 0,
      min: 5,
    });
    home.alerts.set('c', {
      id: 'c',
      user: 'u1',
      system: 'nas',
      name: 'CPU',
      triggered: false,
      value: 80,
      min: 10,
    });
    home.alerts.set('x', { id: 'x', user: 'u2', system: 'nas', name: 'CPU', triggered: true });
    addHistory(data, { id: 'h1', alert: 'd', system: 'nas', name: 'Disk', at: T0 + 60_000 });
    addHistory(data, { id: 'h2', alert: 's', system: 'pi', name: 'Status', at: T0 });
    addHistory(data, {
      id: 'h3',
      alert: 'c',
      system: 'nas',
      name: 'CPU',
      at: T0 - 3_600_000,
      resolved: T0 - 3_000_000,
    });
    data.history.set('pool', {
      id: 'pool',
      user: 'u1',
      alert_id: 'zfs1',
      system: 'nas',
      name: 'Storage Pool: tank',
      created: hubDate(T0 + 120_000),
      resolved: '',
    });
    const view = await watch(alerts);
    await connect(hub, home);

    expect(home.log.filter((l) => l === 'GET /api/collections/alerts/records')).toHaveLength(1);
    expect(view.result.current.all.map((a) => a.id).sort()).toEqual(['c', 'd', 's']);
    expect(view.result.current.all.find((a) => a.id === 'd')).toEqual({
      id: 'd',
      systemId: 'nas',
      kind: 'Disk',
      threshold: 90,
      durationMinutes: 10,
      active: true,
    });
    // Down first, then newest first; the pool has no alert of its own.
    expect(view.result.current.active.map((a) => [a.key, a.kind, a.since, a.subject])).toEqual([
      ['s', 'Status', T0, null],
      ['pool', 'StoragePool', T0 + 120_000, 'tank'],
      ['d', 'Disk', T0 + 60_000, null],
    ]);
    expect(view.result.current.history.entries.find((e) => e.id === 'h3')).toMatchObject({
      alertId: 'c',
      systemName: 'nas-01',
      kind: 'CPU',
      value: 80,
      startedAt: T0 - 3_600_000,
      resolvedAt: T0 - 3_000_000,
    });
  });

  it('resolves live: the alert stops being active and its entry gets a resolved time', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('nas'));
    home.alerts.set('d', {
      id: 'd',
      user: 'u1',
      system: 'nas',
      name: 'Disk',
      triggered: true,
      value: 90,
      min: 10,
    });
    const open = addHistory(data, { id: 'h1', alert: 'd', system: 'nas', name: 'Disk', at: T0 });
    const view = await watch(alerts);
    await connect(hub, home);
    expect(view.result.current.active).toHaveLength(1);

    await act(async () =>
      home.emit('alerts_history', 'update', {
        ...open,
        user: undefined,
        resolved: hubDate(T0 + 600_000),
      }),
    );
    await act(async () =>
      home.emit('alerts', 'update', {
        id: 'd',
        system: 'nas',
        name: 'Disk',
        triggered: false,
        value: 90,
        min: 10,
      }),
    );
    await settle();
    expect(view.result.current.active).toEqual([]);
    expect(view.result.current.history.entries[0]).toMatchObject({
      id: 'h1',
      resolvedAt: T0 + 600_000,
    });

    // A new activation arrives live at the top.
    await act(async () =>
      home.emit('alerts', 'update', {
        id: 'd',
        system: 'nas',
        name: 'Disk',
        triggered: true,
        value: 90,
        min: 10,
      }),
    );
    await act(async () =>
      home.emit('alerts_history', 'create', {
        id: 'h2',
        alert_id: 'd',
        system: 'nas',
        name: 'Disk',
        value: 90,
        created: hubDate(T0 + 900_000),
        resolved: '',
      }),
    );
    await settle();
    expect(view.result.current.active[0]).toMatchObject({ key: 'd', since: T0 + 900_000 });
    expect(view.result.current.history.entries.map((e) => e.id)).toEqual(['h2', 'h1']);
  });

  it('pages older entries newest first without gaps or doubles while new ones arrive', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('nas'));
    const total = HISTORY_PAGE_SIZE * 2 + 7;
    for (let i = 0; i < total; i++) {
      // Two entries share each timestamp, so the cursor must break ties by id.
      addHistory(data, {
        id: `h${String(i).padStart(3, '0')}`,
        system: 'nas',
        name: 'CPU',
        at: T0 - Math.floor(i / 2) * 60_000,
        resolved: T0,
      });
    }
    const view = await watch(alerts);
    await connect(hub, home);
    expect(view.result.current.history).toMatchObject({ loaded: true, hasMore: true });
    expect(view.result.current.history.entries).toHaveLength(HISTORY_PAGE_SIZE);

    await act(async () =>
      home.emit('alerts_history', 'create', {
        id: 'new',
        system: 'nas',
        name: 'CPU',
        created: hubDate(T0 + 60_000),
        resolved: '',
      }),
    );
    await settle();
    await act(() => alerts.loadOlderHistory());
    await act(() => alerts.loadOlderHistory());
    const entries = view.result.current.history.entries;
    expect(view.result.current.history.hasMore).toBe(false);
    expect(entries).toHaveLength(total + 1);
    expect(new Set(entries.map((e) => e.id)).size).toBe(total + 1);
    const times = entries.map((e) => e.startedAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('names the system of an open entry older than the first page', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('nas', 'nas-01'));
    for (let i = 0; i < HISTORY_PAGE_SIZE; i++) {
      addHistory(data, {
        id: `r${i}`,
        system: 'nas',
        name: 'CPU',
        at: T0 - i * 60_000,
        resolved: T0,
      });
    }
    addHistory(data, { id: 'old', system: 'nas', name: 'Disk', at: T0 - 86_400_000 });
    const view = await watch(alerts);
    await connect(hub, home);
    expect(view.result.current.history.entries.find((e) => e.id === 'old')).toMatchObject({
      systemName: 'nas-01',
      resolvedAt: null,
    });
  });

  it('says when loading older entries failed and tries again on the next call', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('nas'));
    for (let i = 0; i < HISTORY_PAGE_SIZE + 1; i++) {
      addHistory(data, {
        id: `h${i}`,
        system: 'nas',
        name: 'CPU',
        at: T0 - i * 60_000,
        resolved: T0,
      });
    }
    const view = await watch(alerts);
    await connect(hub, home);
    home.reachable = false;
    await act(() => alerts.loadOlderHistory());
    expect(view.result.current.history).toMatchObject({ olderFailed: true, loadingOlder: false });
    home.reachable = true;
    await act(() => alerts.loadOlderHistory());
    expect(view.result.current.history).toMatchObject({ olderFailed: false, hasMore: false });
    expect(view.result.current.history.entries).toHaveLength(HISTORY_PAGE_SIZE + 1);
  });
});

describe('changing alerts', () => {
  it('adds one kind for several systems and keeps existing ones unless told to overwrite', async () => {
    const { hub, alerts, home } = setup();
    for (const id of ['a', 'b', 'c']) home.addSystem(system(id));
    home.alerts.set('old', { id: 'old', user: 'u1', system: 'a', name: 'CPU', value: 50, min: 5 });
    const view = await watch(alerts);
    await connect(hub, home);

    await expect(
      alerts.saveAlerts({
        kind: 'CPU',
        threshold: 90,
        durationMinutes: 15,
        systemIds: ['a', 'b', 'c', 'gone'],
        overwrite: false,
      }),
    ).resolves.toEqual({ ok: true });
    await settle();
    const cpu = () =>
      view.result.current.all
        .filter((a) => a.kind === 'CPU')
        .map((a) => [a.systemId, a.threshold, a.durationMinutes])
        .sort();
    expect(cpu()).toEqual([
      ['a', 50, 5],
      ['b', 90, 15],
      ['c', 90, 15],
    ]);

    await act(() =>
      alerts.saveAlerts({
        kind: 'CPU',
        threshold: 70,
        durationMinutes: 1,
        systemIds: ['a', 'b'],
        overwrite: true,
      }),
    );
    await settle();
    expect(cpu()).toEqual([
      ['a', 70, 1],
      ['b', 70, 1],
      ['c', 90, 15],
    ]);

    await act(() => alerts.removeAlerts({ kind: 'CPU', systemIds: ['a', 'c'] }));
    await settle();
    expect(cpu()).toEqual([['b', 70, 1]]);
  });

  it('sends no threshold for status, no duration for certificates, and refuses values out of limits', async () => {
    const { hub, alerts, home } = setup();
    home.addSystem(system('a'));
    await connect(hub, home);

    await act(() =>
      alerts.saveAlerts({
        kind: 'Status',
        threshold: 55,
        durationMinutes: 3,
        systemIds: ['a'],
        overwrite: true,
      }),
    );
    await act(() =>
      alerts.saveAlerts({
        kind: 'NetworkMonitorCert',
        threshold: 30,
        durationMinutes: 10,
        systemIds: ['a'],
        overwrite: true,
      }),
    );
    await act(() =>
      alerts.saveAlerts({
        kind: 'Bandwidth',
        threshold: 2048,
        durationMinutes: 10,
        systemIds: ['a'],
        overwrite: true,
      }),
    );
    const records = [...home.alerts.values()].map((a) => [a.name, a.value, a.min]).sort();
    expect(records).toEqual([
      ['Bandwidth', 2048, 10],
      ['NetworkMonitorCert', 30, 0],
      ['Status', 0, 3],
    ]);

    const writes = () => home.log.filter((l) => l.endsWith('/api/beszel/user-alerts')).length;
    const before = writes();
    for (const bad of [
      { kind: 'CPU' as const, threshold: 100, durationMinutes: 10 },
      { kind: 'CPU' as const, threshold: 0, durationMinutes: 10 },
      { kind: 'CPU' as const, threshold: 80, durationMinutes: 61 },
      { kind: 'NetworkMonitorCert' as const, threshold: 14.5, durationMinutes: 0 },
      { kind: 'Bandwidth' as const, threshold: 6000, durationMinutes: 10 },
    ]) {
      await expect(
        act(() => alerts.saveAlerts({ ...bad, systemIds: ['a'], overwrite: true })),
      ).resolves.toEqual({
        ok: false,
        problem: 'invalid',
      });
    }
    expect(writes()).toBe(before);
  });

  it('reports refusals by the hub in a way the screen can word', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('a'));
    await connect(hub, home);
    data.refuseWrites = { status: 400, message: 'Bad data' };
    await expect(
      alerts.saveAlerts({
        kind: 'CPU',
        threshold: 80,
        durationMinutes: 10,
        systemIds: ['a'],
        overwrite: true,
      }),
    ).resolves.toEqual({ ok: false, problem: 'invalid' });
    data.refuseWrites = null;
    home.reachable = false;
    await expect(
      act(() => alerts.removeAlerts({ kind: 'CPU', systemIds: ['a'] })),
    ).resolves.toEqual({
      ok: false,
      problem: 'unreachable',
    });
  });

  it('lets a readonly user manage their own alerts and quiet hours, as the hub does', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('a'));
    await connect(hub, home, 'viewer@example.com');
    await expect(
      alerts.saveAlerts({
        kind: 'Memory',
        threshold: 90,
        durationMinutes: 10,
        systemIds: ['a'],
        overwrite: true,
      }),
    ).resolves.toEqual({ ok: true });
    await expect(
      alerts.saveQuietHours({
        repeat: 'daily',
        systemId: null,
        start: { hour: 23, minute: 0 },
        end: { hour: 7, minute: 0 },
      }),
    ).resolves.toEqual({ ok: true });
    expect([...home.alerts.values()][0]).toMatchObject({ user: 'u2', name: 'Memory' });
    expect([...data.quietHours.values()][0]).toMatchObject({ user: 'u2' });
  });
});

describe('quiet hours', () => {
  it('creates, changes and deletes windows, stored in UTC, and follows changes made elsewhere', async () => {
    const { hub, alerts, home, data } = setup();
    home.addSystem(system('a'));
    const view = await watch(alerts);
    await connect(hub, home);
    expect(view.result.current.quiet).toEqual({ windows: [], loaded: true });

    await act(() =>
      alerts.saveQuietHours({
        repeat: 'once',
        systemId: 'a',
        start: { year: 2026, month: 12, day: 24, hour: 18, minute: 0 },
        end: { year: 2026, month: 12, day: 26, hour: 9, minute: 30 },
      }),
    );
    const [saved] = [...data.quietHours.values()];
    expect(saved).toMatchObject({
      type: 'one-time',
      system: 'a',
      start: '2026-12-24T18:00:00.000Z',
      end: '2026-12-26T09:30:00.000Z',
    });
    expect(view.result.current.quiet.windows).toEqual([
      {
        id: saved!.id,
        systemId: 'a',
        repeat: 'once',
        start: Date.UTC(2026, 11, 24, 18),
        end: Date.UTC(2026, 11, 26, 9, 30),
      },
    ]);

    await act(() =>
      alerts.saveQuietHours(
        {
          repeat: 'daily',
          systemId: null,
          start: { hour: 23, minute: 0 },
          end: { hour: 7, minute: 0 },
        },
        saved!.id,
      ),
    );
    expect(data.quietHours.get(saved!.id)).toMatchObject({
      type: 'daily',
      system: '',
      start: '2026-12-17T23:00:00.000Z',
      end: '2026-12-17T07:00:00.000Z',
    });
    expect(view.result.current.quiet.windows[0]).toMatchObject({ repeat: 'daily', systemId: null });

    // Someone else adds one in the web dashboard.
    await act(async () =>
      home.emit('quiet_hours', 'create', {
        id: 'web',
        system: '',
        type: 'daily',
        start: '2026-12-01 12:00:00.000Z',
        end: '2026-12-01 13:00:00.000Z',
      }),
    );
    await settle();
    expect(view.result.current.quiet.windows.map((w) => w.id)).toContain('web');

    await act(() => alerts.deleteQuietHours(saved!.id));
    await settle();
    expect(view.result.current.quiet.windows.map((w) => w.id)).toEqual(['web']);
    expect(data.quietHours.has(saved!.id)).toBe(false);
  });

  it('refuses a window that could never be quiet', async () => {
    const { hub, alerts, home } = setup();
    await connect(hub, home);
    await expect(
      alerts.saveQuietHours({
        repeat: 'daily',
        systemId: null,
        start: { hour: 8, minute: 0 },
        end: { hour: 8, minute: 0 },
      }),
    ).resolves.toEqual({ ok: false, problem: 'invalid' });
  });
});

describe('saved data', () => {
  it('shows saved history and quiet hours at start, and removes them with the hub', async () => {
    const storage = new MemoryStorage();
    const network = new FakeNetwork();
    const first = setup({ storage, network });
    first.home.addSystem(system('a'));
    addHistory(first.data, { id: 'h1', system: 'a', name: 'CPU', at: T0, resolved: T0 + 60_000 });
    first.data.quietHours.set('q', {
      id: 'q',
      user: 'u1',
      system: '',
      type: 'daily',
      start: '2026-12-01 23:00:00.000Z',
      end: '2026-12-01 07:00:00.000Z',
    });
    const saved = await connect(first.hub, first.home);
    await settle(ALERTS_CACHE_DELAY_MS);
    expect(storage.getAllKeys()).toContain(`hub.${saved.id}.alerts.v1`);

    first.home.reachable = false;
    const second = setup({ storage, network });
    const view = await watch(second.alerts);
    expect(view.result.current.history.entries.map((e) => e.id)).toEqual(['h1']);
    expect(view.result.current.quiet.windows.map((w) => w.id)).toEqual(['q']);

    await act(() => second.hub.removeHub(saved.id));
    expect(view.result.current.history).toMatchObject({ entries: [], loaded: false });
    expect(view.result.current.quiet.windows).toEqual([]);
    await settle(ALERTS_CACHE_DELAY_MS);
    expect(storage.getAllKeys().filter((k) => k.includes('alerts'))).toEqual([]);
  });
});
