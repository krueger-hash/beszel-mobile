import { act } from '@testing-library/react-native';

import { CACHE_ENTRIES, createHistory, type History } from './history';
import { createHub, type HubCore } from './hub';
import { subscriptionKey } from './realtime';
import type { SystemRecord } from './records';
import { FakeNetwork, type FakeHub } from './testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from './testing/memory';
import type {
  EventStream,
  EventStreamHandlers,
  Transport,
  TransportRequest,
  TransportResponse,
} from './transport';

const HOME = 'https://home.example.com';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface StoredRecord {
  system: string;
  type: string;
  created: number;
  stats: unknown;
}

/**
 * The fake hub plus `system_stats` and `container_stats`, filtered the way the hub filters:
 * by system, type and `created > "…"`.
 */
class HistoryNetwork implements Transport {
  readonly network = new FakeNetwork();
  readonly records: Record<'system_stats' | 'container_stats', StoredRecord[]> = {
    system_stats: [],
    container_stats: [],
  };
  readonly queries: { collection: string; system: string; type: string; after: string }[] = [];
  refuse = false;

  async send(req: TransportRequest): Promise<TransportResponse> {
    const match = /^\/api\/collections\/(system_stats|container_stats)\/records$/.exec(req.path);
    if (!match) return this.network.send(req);
    const collection = match[1] as 'system_stats' | 'container_stats';
    const filter = String(req.query?.filter ?? '');
    const parts = /^system="(.+)" && type="(.+)" && created>"(.+)"$/.exec(filter);
    if (!parts) throw new Error(`Unexpected filter ${filter}`);
    const [, system, type, after] = parts as unknown as [string, string, string, string];
    this.queries.push({ collection, system, type, after });
    if (this.refuse) {
      return {
        kind: 'response',
        status: 403,
        data: { status: 403, message: 'No', data: {} },
        text: '',
      };
    }
    const since = Date.parse(`${after.replace(' ', 'T')}Z`);
    const items = this.records[collection]
      .filter((r) => r.system === system && r.type === type && r.created > since + 999)
      .sort((a, b) => a.created - b.created)
      .map((r) => ({
        created: new Date(r.created).toISOString().replace('T', ' '),
        stats: r.stats,
      }));
    return { kind: 'response', status: 200, data: { items }, text: '' };
  }

  openEvents(url: string, handlers: EventStreamHandlers): EventStream {
    return this.network.openEvents(url, handlers);
  }

  add(collection: 'system_stats' | 'container_stats', record: StoredRecord) {
    this.records[collection].push(record);
  }
}

function system(id: string, status = 'up'): SystemRecord {
  return { id, name: id, status, info: { cpu: 10, mp: 20, dp: 30, v: '0.21.2' } };
}

let ids = 0;

function setup(storage = new MemoryStorage()) {
  const transport = new HistoryNetwork();
  const home = transport.network.addHub(HOME);
  home.addUser({ email: 'me@example.com', password: 'secret' });
  home.addSystem(system('a'));
  const hub = createHub({
    transport,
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
  const history = createHistory({ core: hub, now: () => Date.now() });
  return { hub, home, transport, storage, history };
}

async function settle(ms = 20) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function connect(hub: HubCore, home: FakeHub) {
  hub.start();
  const result = await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
  if (result.status !== 'signedIn') throw new Error('sign-in failed');
  await settle();
  home.connectStreams();
  await settle();
  return result.hub;
}

function watch(history: History, systemId: string, range: Parameters<History['peek']>[1]) {
  let changes = 0;
  const handle = history.watch(systemId, range, () => changes++);
  return { handle, changes: () => changes };
}

const RT_KEY = subscriptionKey('rt_metrics', { system: 'a' });

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 17, 12, 0, 30) });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('loading a time range', () => {
  it('asks for the range record type and only for records inside the range', async () => {
    const { hub, home, transport, history } = setup();
    await connect(hub, home);
    const now = Date.now();
    transport.add('system_stats', {
      system: 'a',
      type: '1m',
      created: now - 2 * HOUR,
      stats: { cpu: 1 },
    });
    transport.add('system_stats', {
      system: 'a',
      type: '1m',
      created: now - 2 * MINUTE,
      stats: { cpu: 5 },
    });
    transport.add('system_stats', {
      system: 'a',
      type: '10m',
      created: now - MINUTE,
      stats: { cpu: 9 },
    });
    transport.add('system_stats', {
      system: 'a',
      type: '1m',
      created: now - MINUTE,
      stats: { cpu: 7 },
    });
    transport.add('container_stats', {
      system: 'a',
      type: '1m',
      created: now - MINUTE,
      stats: [{ n: 'web', c: 2, m: 10 }],
    });

    const { handle } = watch(history, 'a', '1h');
    expect(handle.current().status).toBe('loading');
    await settle();

    const loaded = handle.current();
    expect(loaded.status).toBe('ready');
    expect(loaded.stats.map((p) => p.cpuPercent)).toEqual([5, 7]);
    expect(loaded.containers[0]!.containers.web!.cpuPercent).toBe(2);
    expect(loaded.confirmedAt).toBeGreaterThanOrEqual(now);
    expect(transport.queries).toEqual([
      { collection: 'system_stats', system: 'a', type: '1m', after: '2026-12-17 11:00:30' },
      { collection: 'container_stats', system: 'a', type: '1m', after: '2026-12-17 11:00:30' },
    ]);
  });

  it('shows saved data at once on the next visit, then loads only newer records', async () => {
    const storage = new MemoryStorage();
    const first = setup(storage);
    await connect(first.hub, first.home);
    const now = Date.now();
    first.transport.add('system_stats', {
      system: 'a',
      type: '10m',
      created: now - 20 * MINUTE,
      stats: { cpu: 3 },
    });
    const { handle } = watch(first.history, 'a', '12h');
    await settle();
    expect(handle.current().stats).toHaveLength(1);
    handle.stop();

    // A fresh start of the app, offline at first.
    const second = createHistory({ core: first.hub, now: () => Date.now() });
    const again = second.peek('a', '12h');
    expect(again.status).toBe('saved');
    expect(again.stats.map((p) => p.cpuPercent)).toEqual([3]);
    expect(again.confirmedAt).toBeGreaterThanOrEqual(now);

    first.transport.queries.length = 0;
    const { handle: next } = watch(second, 'a', '12h');
    await settle();
    expect(next.current().status).toBe('ready');
    expect(first.transport.queries[0]!.after).toBe('2026-12-17 11:40:31');
  });

  it('loads a new record when the system reports and one is due', async () => {
    const { hub, home, transport, history } = setup();
    await connect(hub, home);
    transport.add('system_stats', {
      system: 'a',
      type: '1m',
      created: Date.now() - 1000,
      stats: { cpu: 1 },
    });
    const { handle } = watch(history, 'a', '1h');
    await settle();
    expect(handle.current().stats).toHaveLength(1);
    transport.queries.length = 0;

    // Reports before the next record is due cost nothing.
    home.emit('systems', 'update', { ...system('a'), info: { cpu: 11 } });
    await settle();
    expect(transport.queries).toHaveLength(0);

    await settle(MINUTE);
    transport.add('system_stats', {
      system: 'a',
      type: '1m',
      created: Date.now(),
      stats: { cpu: 2 },
    });
    home.emit('systems', 'update', { ...system('a'), info: { cpu: 12 } });
    await settle();
    expect(transport.queries).toHaveLength(2);
    expect(handle.current().stats.map((p) => p.cpuPercent)).toEqual([1, 2]);
  });

  it('says when the hub refuses the history, and keeps trying', async () => {
    const { hub, home, transport, history } = setup();
    await connect(hub, home);
    transport.refuse = true;
    const { handle } = watch(history, 'a', '24h');
    await settle();
    expect(handle.current()).toMatchObject({ status: 'failed', problem: 'forbidden' });

    // Reports of the system do not ask again; the session retries on its own schedule.
    const asked = transport.queries.length;
    home.emit('systems', 'update', { ...system('a'), info: { cpu: 11 } });
    await settle();
    expect(transport.queries).toHaveLength(asked);

    transport.refuse = false;
    await settle(1_100);
    expect(handle.current().status).toBe('ready');
  });

  it(`keeps at most ${CACHE_ENTRIES} saved ranges per hub, dropping the least recent`, async () => {
    const { hub, home, transport, storage, history } = setup();
    const saved = await connect(hub, home);
    const keys = () =>
      [...storage.data.keys()].filter((k) => k.includes('.history.') && !k.includes('index'));
    for (let i = 0; i <= CACHE_ENTRIES; i++) {
      const id = `s${i}`;
      home.addSystem(system(id));
      transport.add('system_stats', {
        system: id,
        type: '1m',
        created: Date.now() - 1000,
        stats: { cpu: i },
      });
      const { handle } = watch(history, id, '1h');
      await settle();
      handle.stop();
    }
    expect(keys()).toHaveLength(CACHE_ENTRIES);
    expect(keys()).not.toContain(`hub.${saved.id}.history.s0.1h.v1`);
    expect(keys()).toContain(`hub.${saved.id}.history.s${CACHE_ENTRIES}.1h.v1`);
  });

  it('forgets the history of a removed hub, saved data included', async () => {
    const { hub, home, transport, storage, history } = setup();
    const saved = await connect(hub, home);
    transport.add('system_stats', {
      system: 'a',
      type: '1m',
      created: Date.now() - 1000,
      stats: { cpu: 1 },
    });
    const { handle, changes } = watch(history, 'a', '1h');
    await settle();
    expect([...storage.data.keys()].some((k) => k.includes('.history.'))).toBe(true);

    const before = changes();
    await act(() => hub.removeHub(saved.id));
    await settle();
    expect([...storage.data.keys()].some((k) => k.includes('.history.'))).toBe(false);
    expect(handle.current().stats).toEqual([]);
    expect(changes()).toBeGreaterThan(before);
  });
});

describe('the live 1 minute range', () => {
  function push(home: FakeHub, message: unknown) {
    for (const stream of home.openStreams()) {
      if (!stream.subscriptions.includes(RT_KEY)) continue;
      stream.handlers.onEvent(RT_KEY, JSON.stringify(message), stream.clientId);
    }
  }
  const subscribed = (home: FakeHub) =>
    home.openStreams().some((s) => s.subscriptions.includes(RT_KEY));

  it('subscribes to rt_metrics while shown, and unsubscribes the moment it is not', async () => {
    const { hub, home, transport, history } = setup();
    await connect(hub, home);
    const { handle } = watch(history, 'a', '1m');
    await settle();
    expect(subscribed(home)).toBe(true);
    expect(transport.queries).toHaveLength(0);

    push(home, { stats: { cpu: 40 }, container: [{ n: 'web', c: 1, m: 5 }], info: {} });
    await settle(1_000);
    push(home, { stats: { cpu: 42 }, container: [], info: {} });
    expect(handle.current().status).toBe('ready');
    expect(handle.current().stats.map((p) => p.cpuPercent)).toEqual([40, 42]);
    expect(handle.current().confirmedAt).toBe(Date.now());

    handle.setActive(false);
    await settle();
    expect(subscribed(home)).toBe(false);
    handle.setActive(true);
    await settle();
    expect(subscribed(home)).toBe(true);
    handle.stop();
    await settle();
    expect(subscribed(home)).toBe(false);
  });

  it('stops everything and leaves no timers when disposed', async () => {
    const { hub, home, history } = setup();
    await connect(hub, home);
    const live = watch(history, 'a', '1m');
    watch(history, 'a', '1h').handle.stop();
    await settle();
    expect(subscribed(home)).toBe(true);
    const timersBefore = jest.getTimerCount();
    const changesBefore = live.changes();

    history.dispose();
    await settle();
    expect(subscribed(home)).toBe(false);
    // The kept-while-unwatched timer of the 1h range is gone.
    expect(jest.getTimerCount()).toBeLessThan(timersBefore);
    push(home, { stats: { cpu: 40 }, container: [], info: {} });
    expect(live.changes()).toBe(changesBefore);
  });

  it('keeps only the last minute', async () => {
    const { hub, home, history } = setup();
    await connect(hub, home);
    const { handle } = watch(history, 'a', '1m');
    await settle();
    for (let i = 0; i < 90; i++) {
      push(home, { stats: { cpu: i } });
      await settle(1_000);
    }
    const { stats } = handle.current();
    expect(stats.length).toBeLessThanOrEqual(61);
    expect(stats.at(-1)!.cpuPercent).toBe(89);
    expect(stats.at(-1)!.time - stats[0]!.time).toBeLessThanOrEqual(MINUTE);
  });

  it('subscribes only while the system is up', async () => {
    const { hub, home, history } = setup();
    home.addSystem(system('a', 'down'));
    await connect(hub, home);
    watch(history, 'a', '1m');
    await settle();
    expect(subscribed(home)).toBe(false);

    home.emit('systems', 'update', system('a', 'up'));
    await settle();
    expect(subscribed(home)).toBe(true);
    home.emit('systems', 'update', system('a', 'paused'));
    await settle();
    expect(subscribed(home)).toBe(false);
  });

  it('saves nothing for the live range', async () => {
    const { hub, home, storage, history } = setup();
    await connect(hub, home);
    watch(history, 'a', '1m');
    await settle();
    push(home, { stats: { cpu: 40 } });
    await settle();
    expect([...storage.data.keys()].some((k) => k.includes('.history.'))).toBe(false);
  });
});
