import { act, render } from '@testing-library/react-native';

import { createHub, type HubCore } from './hub';
import { createMonitors, monitorsKey, RELEASE_DELAY_MS, type Monitors } from './monitors';
import { savedTarget, toHistory, toMonitor, type MonitorRecord } from './monitors-records';
import type { SystemRecord } from './records';
import { FakeNetwork, type FakeHub } from './testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from './testing/memory';
import type { Feed, RequestResult } from './session';
import type { Transport, TransportRequest, TransportResponse } from './transport';

const HOME = 'https://home.example.com';

const json = (status: number, data: unknown): TransportResponse => ({
  kind: 'response',
  status,
  data,
  text: JSON.stringify(data),
});

function system(id: string): SystemRecord {
  return { id, name: id, host: '10.0.0.1', port: '45876', status: 'up', info: { cpu: 1, mp: 40 } };
}

function record(id: string, extra: Partial<MonitorRecord> = {}): MonitorRecord {
  return {
    id,
    system: 's1',
    target: '1.1.1.1',
    protocol: 'icmp',
    port: 0,
    server: '',
    interval: 60,
    skipTlsVerify: false,
    res: 4501,
    resMin1h: 3554,
    resMax1h: 5282,
    resAvg1h: 4412,
    loss1h: 0,
    enabled: true,
    certInfo: null,
    created: '2026-12-18 01:01:10.535Z',
    updated: '2026-12-18 01:05:08.504Z',
    ...extra,
  };
}

/** The fake hub plus the monitor collections, which the shared fake does not know. */
class MonitorRoutes implements Transport {
  monitors = new Map<string, MonitorRecord>();
  stats: unknown[] = [];
  refuse = false;
  log: string[] = [];
  /** While true, list answers wait (with the data of when they were asked). */
  holdLists = false;
  held: (() => void)[] = [];
  constructor(private readonly network: FakeNetwork) {}

  send(req: TransportRequest): Promise<TransportResponse> {
    if (req.path === '/api/collections/network_monitors/records') {
      this.log.push('monitors');
      if (this.refuse) return Promise.resolve(json(403, { data: {}, message: 'no', status: 403 }));
      if (req.query?.sort !== 'id') throw new Error('monitors listed without a stable sort');
      const items = [...this.monitors.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((m) => ({ ...m }));
      const answer = json(200, { items });
      if (!this.holdLists) return Promise.resolve(answer);
      return new Promise((resolve) => this.held.push(() => resolve(answer)));
    }
    if (req.path === '/api/collections/network_monitor_stats/records') {
      this.log.push(`stats ${String(req.query?.filter ?? '')}`);
      return Promise.resolve(json(200, { items: this.stats }));
    }
    return this.network.send(req);
  }

  openEvents: Transport['openEvents'] = (url, handlers) => this.network.openEvents(url, handlers);
}

function setup(storage = new MemoryStorage(), network = new FakeNetwork()) {
  const home = network.hubs.get(HOME) ?? network.addHub(HOME);
  if (home.users.size === 0) home.addUser({ email: 'me@example.com', password: 'secret' });
  const routes = new MonitorRoutes(network);
  const hub = createHub({
    transport: routes,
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
  const monitors = createMonitors({ core: hub, storage, now: () => Date.now() });
  return { hub, home, routes, storage, network, monitors };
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

interface Seen {
  all: ReturnType<Monitors['useAll']>;
  forSystem: ReturnType<Monitors['useForSystem']>;
  status: ReturnType<Monitors['useStatus']>;
}

async function watch(monitors: Monitors): Promise<Seen> {
  const seen = {} as Seen;
  function Watcher() {
    seen.all = monitors.useAll();
    seen.forSystem = monitors.useForSystem('s1');
    seen.status = monitors.useStatus();
    return null;
  }
  await render(<Watcher />);
  return seen;
}

async function open(monitors: Monitors): Promise<() => Promise<void>> {
  function Live() {
    monitors.useLive();
    return null;
  }
  const view = await render(<Live />);
  return async () => {
    await view.unmount();
    await settle(RELEASE_DELAY_MS + 10);
  };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('records', () => {
  it('turns terse records into named values in milliseconds', () => {
    expect(toMonitor(record('a'))).toMatchObject({
      id: 'a',
      systemId: 's1',
      name: null,
      kind: 'icmp',
      port: null,
      dnsServer: null,
      status: 'up',
      intervalSeconds: 60,
      responseMs: 4.501,
      averageResponse1hMs: 4.412,
      loss1hPercent: 0,
      certificate: null,
      updatedAt: Date.parse('2026-12-18T01:05:08.504Z'),
    });
  });

  it('tells the kinds apart, with https for HTTP monitors of https targets', () => {
    const https = toMonitor(
      record('h', {
        protocol: 'http',
        target: 'https://shop.example.com',
        certInfo: { expires: 1_800_000_000_000, issuer: 'Demo CA' },
      }),
    );
    expect(https).toMatchObject({
      kind: 'https',
      certificate: { expiresAt: 1_800_000_000_000, issuer: 'Demo CA' },
    });
    expect(toMonitor(record('t', { protocol: 'tcp', port: 5432 }))).toMatchObject({
      kind: 'tcp',
      port: 5432,
    });
    expect(toMonitor(record('d', { protocol: 'dns', server: '9.9.9.9' }))).toMatchObject({
      kind: 'dns',
      dnsServer: '9.9.9.9',
    });
    expect(toMonitor(record('n', { name: 'Shop' })).name).toBe('Shop');
  });

  it('says down, paused or pending from the latest result', () => {
    expect(toMonitor(record('a', { res: 0 })).status).toBe('down');
    expect(toMonitor(record('a', { res: 0, enabled: false })).status).toBe('paused');
    expect(toMonitor(record('a', { res: 0, updated: '2026-12-18 01:01:10.535Z' })).status).toBe(
      'pending',
    );
  });

  it('saves URL targets without passwords or queries', () => {
    expect(savedTarget('https://user:hunter2@shop.example.com/health?token=abc#x')).toBe(
      'https://shop.example.com/health',
    );
    // Go's url.Parse splits the authority at the last `@`, so the password may hold one.
    expect(savedTarget('https://admin:p@ss@shop.example.com/')).toBe('https://shop.example.com/');
    expect(savedTarget('https://admin:p%40ss:x@shop.example.com:8443/a')).toBe(
      'https://shop.example.com:8443/a',
    );
    expect(savedTarget('http://user:pw@[2001:db8::1]:8080/x?y=1')).toBe(
      'http://[2001:db8::1]:8080/x',
    );
    // Without confidence about where the authority ends, keep nothing before the last `@`.
    expect(savedTarget('https://u:pa/ss@shop.example.com/')).toBe('shop.example.com/');
    expect(savedTarget('admin:secret@shop.example.com')).toBe('shop.example.com');
    expect(savedTarget('user@host@db.internal')).toBe('db.internal');
    // An `@` in the path or the query must not bring the query back.
    expect(savedTarget('https://u:pw@host/@me?email=a@b.com&password=SECRET')).toBe('me');
    expect(savedTarget('https://host/x@y/z?k=v@w&token=SECRET')).toBe('y/z');
    expect(savedTarget('https://host/a@b#x@y&key=SECRET')).toBe('b');
    expect(savedTarget('host.example?token=SECRET')).toBe('host.example');
    // Line breaks must not hide a query from the clean-up.
    expect(savedTarget('https://u:pw@host/p?token=SECRET\nx')).toBe('https://host/p');
    expect(savedTarget('https://host/p?token=SECRET\r\nx')).toBe('https://host/p');
    expect(savedTarget('https://u:pw@host/p?t=S\u2028x')).toBe('https://host/p');
    expect(savedTarget('https://u:pw@host/a\nb')).toBe('https://host/a\nb');
    expect(savedTarget('1.1.1.1')).toBe('1.1.1.1');
    expect(savedTarget('db-primary.internal')).toBe('db-primary.internal');
  });

  it('turns stats records into response times and packet loss', () => {
    const history = toHistory(
      [
        {
          created: 2_000,
          res_min: 1000,
          res_max: 3000,
          res_sum: 4000,
          total_count: 2,
          success_count: 2,
        },
        { created: 1_000, res_min: 0, res_max: 0, res_sum: 0, total_count: 4, success_count: 0 },
        {
          created: 3_000,
          res_min: 500,
          res_max: 500,
          res_sum: 500,
          total_count: 4,
          success_count: 1,
        },
      ],
      99,
    );
    expect(history).toEqual({
      times: [1_000, 2_000, 3_000],
      averageMs: [null, 2, 0.5],
      minMs: [null, 1, 0.5],
      maxMs: [null, 3, 0.5],
      lossPercent: [100, 0, 75],
      loadedAt: 99,
    });
  });
});

describe('live monitors', () => {
  it('loads only while a screen keeps them live, and follows live events', async () => {
    const { hub, home, routes, monitors } = setup();
    home.addSystem(system('s1'));
    routes.monitors.set('a', record('a'));
    routes.monitors.set('b', record('b', { system: 's2' }));
    await signIn(hub, home);
    const seen = await watch(monitors);
    expect(routes.log).toEqual([]);

    const close = await open(monitors);
    home.connectStreams();
    await settle();
    expect(routes.log).toEqual(['monitors']);
    expect(seen.status).toMatchObject({ loaded: true, problem: null });
    expect(Object.keys(seen.all)).toEqual(['a', 'b']);
    expect(seen.forSystem.map((m) => m.id)).toEqual(['a']);
    const untouched = seen.all.b;

    await act(async () => {
      home.emit('network_monitors', 'update', record('a', { res: 0 }));
    });
    expect(seen.all.a?.status).toBe('down');
    expect(seen.all.b).toBe(untouched);

    await act(async () => {
      home.emit('network_monitors', 'delete', record('b', { system: 's2' }));
    });
    expect(Object.keys(seen.all)).toEqual(['a']);

    await close();
    expect(seen.status.loaded).toBe(false);
  });

  it('never lets an older full answer overwrite a newer live event', async () => {
    const { hub, home, routes, monitors } = setup();
    routes.monitors.set('a', record('a'));
    await signIn(hub, home);
    const seen = await watch(monitors);
    await open(monitors);
    home.connectStreams();
    await settle();
    expect(seen.all.a?.status).toBe('up');

    routes.holdLists = true;
    let refreshed = false;
    void monitors.refresh().then(() => (refreshed = true));
    await settle();
    await act(async () => {
      home.emit('network_monitors', 'update', record('a', { res: 0 }));
    });
    expect(seen.all.a?.status).toBe('down');
    await act(async () => {
      for (const release of routes.held.splice(0)) release();
    });
    await settle();
    expect(refreshed).toBe(true);
    expect(seen.all.a?.status).toBe('down');
  });

  it('applies events that arrive before the first load finishes, after it', async () => {
    // A core that hands the feed to the test, as a session that delivers events early would.
    let feed: Feed | null = null;
    let answer: (value: RequestResult<unknown>) => void = () => {};
    const core = {
      attach(f: Feed) {
        feed = f;
        return () => {};
      },
      request: <T,>() =>
        new Promise<RequestResult<T>>(
          (resolve) => (answer = resolve as (value: RequestResult<unknown>) => void),
        ),
      getState: () =>
        ({ hubs: [{ id: 'h1' }], activeHubId: 'h1', connection: 'live', systems: {} }) as never,
      subscribe: () => () => {},
    };
    const monitors = createMonitors({ core, storage: new MemoryStorage(), now: () => 1 });
    await open(monitors);
    const loading = feed!.load({ hubId: 'h1', request: core.request, isCurrent: () => true });
    const onEvent = feed!.topics![0]!.onEvent;
    onEvent({ action: 'update', record: record('a', { res: 0 }) });
    onEvent({ action: 'create', record: record('b') });
    answer({ ok: true, data: { items: [record('a')] } });
    await act(async () => {
      await loading;
    });
    expect(monitors.getState().monitors.a?.status).toBe('down');
    expect(Object.keys(monitors.getState().monitors).sort()).toEqual(['a', 'b']);
  });

  it('says why the hub refused the monitors', async () => {
    const { hub, home, routes, monitors } = setup();
    routes.refuse = true;
    await signIn(hub, home);
    const seen = await watch(monitors);
    await open(monitors);
    home.connectStreams();
    await settle();
    expect(seen.status.problem).toBe('forbidden');
    expect(seen.all).toEqual({});
  });

  it('saves monitors per hub without secrets, shows them at once, and forgets them with the hub', async () => {
    const storage = new MemoryStorage();
    const network = new FakeNetwork();
    const first = setup(storage, network);
    first.home.addSystem(system('s1'));
    first.routes.monitors.set(
      'a',
      record('a', { protocol: 'http', target: 'https://me:hunter2@shop.example.com/?key=1' }),
    );
    await signIn(first.hub, first.home);
    const close = await open(first.monitors);
    first.home.connectStreams();
    await settle();
    await close();
    const text = storage.getString(monitorsKey('h1'));
    expect(text).toContain('https://shop.example.com/');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('key=1');
    first.monitors.dispose();

    // A cold start without network: saved monitors show at once, marked as not loaded.
    const second = setup(storage, network);
    second.home.reachable = false;
    second.hub.start();
    const seen = await watch(second.monitors);
    await open(second.monitors);
    await settle();
    expect(Object.keys(seen.all)).toEqual(['a']);
    expect(seen.status).toMatchObject({ loaded: false });
    expect(seen.status.dataTime).toEqual(expect.any(Number));

    await act(() => second.hub.removeHub('h1'));
    expect(storage.getString(monitorsKey('h1'))).toBeUndefined();
    expect(seen.all).toEqual({});
    await settle(10_000);
    expect(storage.getString(monitorsKey('h1'))).toBeUndefined();
  });

  it('loads one monitor’s history for a time range', async () => {
    const { hub, home, routes, monitors } = setup();
    await signIn(hub, home);
    routes.stats = [
      {
        created: 1_000,
        res_min: 2000,
        res_max: 2000,
        res_sum: 2000,
        total_count: 1,
        success_count: 1,
      },
    ];
    const result = await monitors.loadHistory({ id: 'a', systemId: 's1' }, '12h');
    expect(result).toMatchObject({ ok: true, data: { times: [1_000], averageMs: [2] } });
    expect(routes.log.at(-1)).toMatch(/^stats monitor='a' && type='10m' && created > \d+$/);
    expect(await monitors.loadHistory({ id: "a' || 1=1", systemId: 's1' }, '1h')).toEqual({
      ok: false,
      problem: 'unexpected',
    });
  });
});
