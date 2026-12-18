import { act, render } from '@testing-library/react-native';

import {
  createContainers,
  containersKey,
  MAX_SAVED_CONTAINERS,
  REFRESH_DELAY_MS,
  RELEASE_DELAY_MS,
  type Containers,
} from './containers';
import {
  cleanLogs,
  parseContainerInfo,
  stripTerminalCodes,
  toContainer,
  toHistory,
  type ContainerRecord,
} from './containers-records';
import { createHub, type HubCore } from './hub';
import type { SystemRecord } from './records';
import { FakeNetwork, type FakeHub } from './testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from './testing/memory';
import type { Transport, TransportRequest, TransportResponse } from './transport';

const HOME = 'https://home.example.com';
const MB = 1024 * 1024;

const json = (status: number, data: unknown): TransportResponse => ({
  kind: 'response',
  status,
  data,
  text: JSON.stringify(data),
});

function system(id: string, cpu = 10): SystemRecord {
  return { id, name: id, host: '10.0.0.1', port: '45876', status: 'up', info: { cpu, mp: 40 } };
}

function record(
  id: string,
  systemId: string,
  extra: Partial<ContainerRecord> = {},
): ContainerRecord {
  return {
    id,
    system: systemId,
    name: `app-${id}`,
    image: 'nginx:1.27',
    ports: '',
    status: 'Up 3 days',
    health: 0,
    cpu: 1.5,
    memory: 64,
    net: 2048,
    updatable: false,
    updated: Date.now(),
    ...extra,
  };
}

/** The fake hub plus the container routes, which the shared fake does not know. */
class ContainerRoutes implements Transport {
  containers = new Map<string, ContainerRecord>();
  stats: { system: string; type: string; created: string; stats: unknown[] }[] = [];
  detailsUnavailable = false;
  info = '{}';
  logs = '';
  agentFails = false;
  log: string[] = [];
  /** While true, container list answers wait (with the data of when they were asked). */
  holdLists = false;
  held: (() => void)[] = [];
  constructor(private readonly network: FakeNetwork) {}

  send(req: TransportRequest): Promise<TransportResponse> {
    const filter = String(req.query?.filter ?? '');
    if (req.path === '/api/collections/containers/records') {
      this.log.push(`containers ${filter}`);
      const systems = [...filter.matchAll(/system='([^']+)'/g)].map((m) => m[1]);
      const items = [...this.containers.values()]
        .filter((c) => systems.length === 0 || systems.includes(c.system))
        .map((c) => ({ ...c }));
      // Without a sort PocketBase pages in no fixed order; the module must ask for one.
      if (req.query?.sort !== 'id') throw new Error('containers listed without a stable sort');
      items.sort((a, b) => a.id.localeCompare(b.id));
      const page = Number(req.query?.page ?? 1);
      const perPage = Number(req.query?.perPage ?? 500);
      const answer = json(200, { items: items.slice((page - 1) * perPage, page * perPage) });
      if (!this.holdLists) return Promise.resolve(answer);
      return new Promise((resolve) => this.held.push(() => resolve(answer)));
    }
    if (req.path === '/api/collections/container_stats/records') {
      this.log.push(`stats ${filter}`);
      return Promise.resolve(json(200, { items: this.stats }));
    }
    const detail = /^\/api\/beszel\/containers\/(info|logs)$/.exec(req.path);
    if (detail) {
      this.log.push(`${detail[1]} ${req.query?.system} ${req.query?.container}`);
      if (this.detailsUnavailable) {
        return Promise.resolve({ kind: 'response', status: 404, data: null, text: '<html>' });
      }
      if (this.agentFails) {
        return Promise.resolve(
          json(500, { data: {}, message: 'Something went wrong.', status: 500 }),
        );
      }
      return Promise.resolve(
        json(200, { [detail[1]!]: detail[1] === 'info' ? this.info : this.logs }),
      );
    }
    return this.network.send(req);
  }

  openEvents: Transport['openEvents'] = (url, handlers) => this.network.openEvents(url, handlers);
}

function setup(storage = new MemoryStorage(), network = new FakeNetwork()) {
  const home = network.hubs.get(HOME) ?? network.addHub(HOME);
  if (home.users.size === 0) home.addUser({ email: 'me@example.com', password: 'secret' });
  const routes = new ContainerRoutes(network);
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
  const containers = createContainers({ core: hub, storage, now: () => Date.now() });
  return { hub, home, routes, storage, network, containers };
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

/** What a screen would see, kept current by a mounted watcher. */
interface Seen {
  all: ReturnType<Containers['useAll']>;
  status: ReturnType<Containers['useStatus']>;
}

async function watch(containers: Containers): Promise<Seen> {
  const seen = {} as Seen;
  function Watcher() {
    seen.all = containers.useAll();
    seen.status = containers.useStatus();
    return null;
  }
  await render(<Watcher />);
  return seen;
}

/** Keeps containers live as an open screen does; returns a function that closes it. */
async function open(containers: Containers): Promise<() => Promise<void>> {
  function Live() {
    containers.useLive();
    return null;
  }
  const view = await render(<Live />);
  return async () => {
    await view.unmount();
    // The feed is let go a moment after the last screen, see RELEASE_DELAY_MS.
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
  it('turns terse records into named values', () => {
    const container = toContainer(
      record('abc', 's1', {
        memory: 512,
        health: 3,
        status: 'Up 2 hours (unhealthy)',
        ports: '80, 443',
      }),
    );
    expect(container).toMatchObject({
      id: 'abc',
      systemId: 's1',
      name: 'app-abc',
      memoryBytes: 512 * MB,
      health: 'unhealthy',
      state: 'running',
      ports: '80, 443',
      stack: null,
      networkBytesPerSecond: 2048,
    });
    expect(toContainer(record('x', 's1', { ports: '', stack: 'media' }))).toMatchObject({
      ports: null,
      stack: 'media',
    });
    expect(toContainer(record('y', 's1', { status: 'Exited (1) 2 min ago' })).state).toBe('exited');
    expect(toContainer(record('z', 's1', { status: 'Up 1 h (Paused)', health: 9 }))).toMatchObject({
      state: 'paused',
      health: 'none',
    });
  });

  it('reads container info and keeps environment values apart', () => {
    const info = parseContainerInfo(
      JSON.stringify({
        Id: 'abc123',
        Created: '2026-12-02T16:29:54.000Z',
        Path: '/entrypoint.sh',
        Args: ['postgres'],
        State: { Status: 'running', ExitCode: 0, StartedAt: '0001-01-01T00:00:00Z' },
        RestartCount: 2,
        Config: {
          Env: ['PASSWORD=hunter2', 'EMPTY'],
          Labels: { b: '2', a: '1' },
        },
        HostConfig: { RestartPolicy: { Name: 'always' }, NetworkMode: 'bridge' },
        NetworkSettings: {
          Ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '5432' }], '9000/tcp': null },
          Networks: { bridge: { IPAddress: '172.17.0.2' } },
        },
        Mounts: [{ Type: 'volume', Name: 'data', Destination: '/data', RW: false }],
      }),
    );
    expect(info).toMatchObject({
      fullId: 'abc123',
      createdAt: Date.parse('2026-12-02T16:29:54.000Z'),
      startedAt: null,
      command: '/entrypoint.sh postgres',
      restartCount: 2,
      restartPolicy: 'always',
      environment: [
        { name: 'PASSWORD', value: 'hunter2' },
        { name: 'EMPTY', value: '' },
      ],
      labels: [
        { name: 'a', value: '1' },
        { name: 'b', value: '2' },
      ],
      ports: [
        { container: '5432/tcp', host: '0.0.0.0:5432' },
        { container: '9000/tcp', host: null },
      ],
      networks: [{ name: 'bridge', ipAddress: '172.17.0.2' }],
      mounts: [{ type: 'volume', source: 'data', destination: '/data', readOnly: true }],
    });
    expect(parseContainerInfo('not json')).toBeNull();
  });

  it('strips terminal colour codes from logs and keeps their end', () => {
    expect(stripTerminalCodes('\u001b[31mred\u001b[0m\r\nok\u0007\tdone')).toBe('red\nok\tdone');
    const long = Array.from({ length: 100_000 }, (_, i) => `line ${i}`).join('\n');
    const kept = cleanLogs(long);
    expect(kept.olderOmitted).toBe(true);
    expect(kept.text.length).toBeLessThanOrEqual(512 * 1024);
    expect(kept.text.endsWith('line 99999')).toBe(true);
    expect(kept.text.startsWith('line ')).toBe(true);
    expect(cleanLogs('short')).toEqual({ text: 'short', olderOmitted: false });
  });

  it('picks one container out of the system history, with holes where it was missing', () => {
    const history = toHistory(
      [
        { created: '2026-12-17 21:00:00.000Z', stats: [{ n: 'web', c: 5, m: 100, b: [10, 20] }] },
        { created: '2026-12-17 21:01:00.000Z', stats: [{ n: 'db', c: 1, m: 1 }] },
        { created: '2026-12-17 21:02:00.000Z', stats: [{ n: 'web', c: 7, m: 1, ns: 1, nr: 2 }] },
      ],
      'web',
      123,
    );
    expect(history).toEqual({
      times: [
        Date.parse('2026-12-17T21:00:00Z'),
        Date.parse('2026-12-17T21:01:00Z'),
        Date.parse('2026-12-17T21:02:00Z'),
      ],
      cpuPercent: [5, null, 7],
      memoryBytes: [100 * MB, null, MB],
      sentBytesPerSecond: [10, null, MB],
      receivedBytesPerSecond: [20, null, 2 * MB],
      loadedAt: 123,
    });
  });
});

describe('live containers', () => {
  it('loads only while a screen keeps them live', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    routes.containers.set('a', record('a', 's1'));
    await signIn(hub, home);
    const seen = await watch(containers);
    expect(routes.log).toEqual([]);

    const close = await open(containers);
    await settle();
    expect(routes.log).toEqual(['containers ']);
    expect(seen.status).toMatchObject({ loaded: true, problem: null });
    expect(Object.keys(seen.all)).toEqual(['a']);

    await close();
    expect(seen.status.loaded).toBe(false);
    home.emit('systems', 'update', system('s1', 50));
    await settle(REFRESH_DELAY_MS + 100);
    expect(routes.log).toEqual(['containers ']);
  });

  it('keeps the feed, without loading again, when one screen hands over to the next', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    routes.containers.set('a', record('a', 's1'));
    await signIn(hub, home);
    const seen = await watch(containers);
    function Live() {
      containers.useLive();
      return null;
    }
    const list = await render(<Live />);
    await settle();
    expect(routes.log).toEqual(['containers ']);

    // The list lets go first, the detail takes hold right after, as in one navigation.
    await list.unmount();
    expect(seen.status.loaded).toBe(true);
    const closeDetail = await open(containers);
    await settle(RELEASE_DELAY_MS + 10);
    expect(seen.status.loaded).toBe(true);
    expect(routes.log).toEqual(['containers ']);

    await closeDetail();
    expect(seen.status.loaded).toBe(false);
  });

  it('reloads the containers of a system that reported, keeping unchanged ones as they were', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    home.addSystem(system('s2'));
    routes.containers.set('a', record('a', 's1'));
    routes.containers.set('b', record('b', 's1'));
    routes.containers.set('c', record('c', 's2'));
    await signIn(hub, home);
    const seen = await watch(containers);
    await open(containers);
    await settle();
    const before = seen.all;

    routes.containers.set('a', record('a', 's1', { cpu: 80, updated: before.b!.updatedAt! }));
    home.emit('systems', 'update', system('s1', 50));
    await settle(REFRESH_DELAY_MS + 100);

    expect(routes.log.at(-1)).toBe("containers system='s1'");
    const after = seen.all;
    expect(after.a!.cpuPercent).toBe(80);
    expect(after.a).not.toBe(before.a);
    expect(after.b).toBe(before.b);
    expect(after.c).toBe(before.c);
  });

  it('drops containers that stopped reporting while their system still does', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    const now = Date.now();
    routes.containers.set('a', record('a', 's1', { updated: now }));
    routes.containers.set('old', record('old', 's1', { updated: now - 5 * 60_000 }));
    await signIn(hub, home);
    const seen = await watch(containers);
    await open(containers);
    await settle();
    expect(Object.keys(seen.all)).toEqual(['a']);
  });

  it('saves containers per hub, shows them at once, and forgets them with the hub', async () => {
    const storage = new MemoryStorage();
    const network = new FakeNetwork();
    const first = setup(storage, network);
    first.home.addSystem(system('s1'));
    first.routes.containers.set('a', record('a', 's1'));
    await signIn(first.hub, first.home);
    const close = await open(first.containers);
    await settle();
    await close();
    expect(storage.getString(containersKey('h1'))).toContain('"a"');
    first.containers.dispose();

    // A cold start without network: saved containers show at once, marked as not loaded.
    const second = setup(storage, network);
    second.home.reachable = false;
    second.hub.start();
    const seen = await watch(second.containers);
    await open(second.containers);
    await settle();
    expect(Object.keys(seen.all)).toEqual(['a']);
    expect(seen.status).toMatchObject({ loaded: false });
    expect(seen.status.dataTime).toEqual(expect.any(Number));

    await act(() => second.hub.removeHub('h1'));
    expect(storage.getString(containersKey('h1'))).toBeUndefined();
    expect(seen.all).toEqual({});
    await settle(10_000);
    expect(storage.getString(containersKey('h1'))).toBeUndefined();
  });

  it(`saves at most ${MAX_SAVED_CONTAINERS} containers, trouble first, and says so`, async () => {
    const storage = new MemoryStorage();
    const network = new FakeNetwork();
    const first = setup(storage, network);
    first.home.addSystem(system('s1'));
    const now = Date.now();
    for (let i = 0; i < MAX_SAVED_CONTAINERS + 50; i++) {
      first.routes.containers.set(`c${i}`, record(`c${i}`, 's1', { updated: now - (i % 60) }));
    }
    // Sorted by id this one comes last, beyond what fits.
    first.routes.containers.set(
      'zz-sick',
      record('zz-sick', 's1', { health: 3, updated: now - 59 }),
    );
    await signIn(first.hub, first.home);
    const close = await open(first.containers);
    await settle();
    // Every page arrived: nothing is skipped between pages.
    expect(Object.keys(first.containers.getState().containers)).toHaveLength(
      MAX_SAVED_CONTAINERS + 51,
    );
    await close();
    const saved = JSON.parse(storage.getString(containersKey('h1'))!) as {
      containers: { id: string }[];
    };
    expect(saved.containers).toHaveLength(MAX_SAVED_CONTAINERS);
    expect(saved.containers[0]!.id).toBe('zz-sick');
    first.containers.dispose();

    const second = setup(storage, network);
    second.home.reachable = false;
    second.hub.start();
    const seen = await watch(second.containers);
    await open(second.containers);
    await settle();
    expect(seen.status.savedTotal).toBe(MAX_SAVED_CONTAINERS + 51);
  });

  it('stops loading while the screen is not focused', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    routes.containers.set('a', record('a', 's1'));
    await signIn(hub, home);
    function Tab({ focused }: { focused: boolean }) {
      containers.useLive(focused);
      return null;
    }
    const view = await render(<Tab focused />);
    await settle();
    expect(routes.log).toEqual(['containers ']);
    await view.rerender(<Tab focused={false} />);
    home.emit('systems', 'update', system('s1', 50));
    await settle(REFRESH_DELAY_MS + 100);
    expect(routes.log).toEqual(['containers ']);
    await view.rerender(<Tab focused />);
    await settle();
    expect(routes.log).toEqual(['containers ', 'containers ']);
  });

  it('never applies an older answer over a newer one', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    routes.containers.set('a', record('a', 's1', { cpu: 1 }));
    await signIn(hub, home);
    const seen = await watch(containers);
    await open(containers);
    await settle();

    // First reload is asked while the value is 2, and its answer is held.
    routes.containers.set('a', record('a', 's1', { cpu: 2 }));
    routes.holdLists = true;
    home.emit('systems', 'update', system('s1', 20));
    await settle(REFRESH_DELAY_MS + 100);
    const older = routes.held.shift()!;

    // A second reload, asked later, answers 3 first.
    routes.containers.set('a', record('a', 's1', { cpu: 3 }));
    routes.holdLists = false;
    home.emit('systems', 'update', system('s1', 30));
    await settle(REFRESH_DELAY_MS + 100);
    expect(seen.all.a!.cpuPercent).toBe(3);

    await act(async () => older());
    await settle();
    expect(seen.all.a!.cpuPercent).toBe(3);

    // The same holds for a full reload overtaken by a newer one.
    routes.containers.set('a', record('a', 's1', { cpu: 4 }));
    routes.holdLists = true;
    const slow = containers.refresh();
    await settle();
    const olderFull = routes.held.shift()!;
    routes.containers.set('a', record('a', 's1', { cpu: 5 }));
    routes.holdLists = false;
    await act(() => containers.refresh());
    await act(async () => {
      olderFull();
      await slow;
    });
    expect(seen.all.a!.cpuPercent).toBe(5);
  });
});

describe('details', () => {
  const ref = { id: 'abcdef123456', systemId: 's1', name: 'web' };

  it('fetches info and logs on demand', async () => {
    const { hub, home, routes, containers, storage } = setup();
    home.addSystem(system('s1'));
    await signIn(hub, home);
    routes.info = JSON.stringify({ Id: 'abc', Config: { Env: ['TOKEN=secret'] } });
    routes.logs = '\u001b[32mstarted\u001b[0m\nready';

    const info = await containers.fetchInfo(ref);
    expect(info).toMatchObject({ ok: true, data: { fullId: 'abc' } });
    await expect(containers.fetchLogs(ref)).resolves.toEqual({
      ok: true,
      data: { text: 'started\nready', olderOmitted: false },
    });
    expect(routes.log).toEqual(['info s1 abcdef123456', 'logs s1 abcdef123456']);
    // Nothing of it is saved.
    for (const key of storage.getAllKeys()) expect(storage.getString(key)).not.toContain('secret');
  });

  it('says when a hub has container details turned off', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    await signIn(hub, home);
    routes.detailsUnavailable = true;
    await expect(containers.fetchLogs(ref)).resolves.toEqual({
      ok: false,
      problem: 'detailsUnavailable',
    });
    await expect(containers.fetchInfo(ref)).resolves.toEqual({
      ok: false,
      problem: 'detailsUnavailable',
    });
    routes.detailsUnavailable = false;
    routes.agentFails = true;
    await expect(containers.fetchLogs(ref)).resolves.toEqual({ ok: false, problem: 'agentFailed' });
  });

  it('loads one container’s history for a time range', async () => {
    const { hub, home, routes, containers } = setup();
    home.addSystem(system('s1'));
    await signIn(hub, home);
    routes.stats = [
      {
        system: 's1',
        type: '10m',
        created: '2026-12-17 21:00:00.000Z',
        stats: [{ n: 'web', c: 3, m: 2 }],
      },
    ];
    const result = await containers.loadHistory(ref, '12h');
    expect(result).toMatchObject({ ok: true, data: { cpuPercent: [3], memoryBytes: [2 * MB] } });
    expect(routes.log.at(-1)).toMatch(
      /^stats system='s1' && type='10m' && created > '\d{4}-\d\d-\d\d /,
    );
  });
});
