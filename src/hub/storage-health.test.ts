import { act } from '@testing-library/react-native';

import { createHub, type HubCore } from './hub';
import type { SystemRecord } from './records';
import { CACHE_ENTRIES, createStorageHealth, storageKey } from './storage-health';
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

type Collection = 'smart_devices' | 'zfs_pools';

/** The fake hub plus `smart_devices` and `zfs_pools`, filtered by system as the hub does. */
class StorageNetwork implements Transport {
  readonly network = new FakeNetwork();
  readonly records: Record<Collection, Record<string, unknown>[]> = {
    smart_devices: [],
    zfs_pools: [],
  };
  /** Records of other hubs by address; `records` belong to HOME. */
  readonly otherHubs = new Map<string, Record<Collection, Record<string, unknown>[]>>();
  readonly queries: { collection: Collection; filter: string }[] = [];
  refuse: Collection[] = [];
  /** The status a refused collection answers with. */
  refuseStatus = 404;
  /** While set, answers wait until it resolves. */
  gate: Promise<void> | null = null;

  async send(req: TransportRequest): Promise<TransportResponse> {
    const match = /^\/api\/collections\/(smart_devices|zfs_pools)\/records$/.exec(req.path);
    if (!match) return this.network.send(req);
    const collection = match[1] as Collection;
    const filter = String(req.query?.filter ?? '');
    this.queries.push({ collection, filter });
    if (this.refuse.includes(collection)) {
      const status = this.refuseStatus;
      return {
        kind: 'response',
        status,
        data: { status, message: 'Refused.', data: {} },
        text: '',
      };
    }
    if (this.gate) await this.gate;
    const system = /^system='(.+)'$/.exec(filter)?.[1];
    const records = this.otherHubs.get(req.baseUrl) ?? this.records;
    const items = records[collection].filter((r) => r.system === system);
    return { kind: 'response', status: 200, data: { items }, text: '' };
  }

  openEvents(url: string, handlers: EventStreamHandlers): EventStream {
    return this.network.openEvents(url, handlers);
  }
}

function system(id: string): SystemRecord {
  return { id, name: id, status: 'up', info: { cpu: 10, mp: 20, dp: 30, v: '0.21.2' } };
}

const sda = {
  id: 'd1',
  system: 'nas',
  name: '/dev/sda',
  model: 'WDC WD140EFGX-68B0GN0',
  state: 'PASSED',
  capacity: 14e12,
  temp: 38,
  firmware: '81.00A81',
  serial: 'ZLAC0B04',
  type: 'sat',
  hours: 21877,
  cycles: 0,
  attributes: [
    { id: 5, n: 'Reallocated_Sector_Ct', v: 100, w: 100, t: 10, rv: 0 },
    { id: 9, n: 'Power_On_Hours', v: 75, w: 75, rv: 21877, rs: '21877 (2y 6m)' },
    { n: 'DataUnitsWritten', rv: 123 },
    { id: 197, n: 'Current_Pending_Sector', v: 1, w: 1, t: 0, rv: 8, wf: 'FAILING_NOW' },
  ],
  updated: '2026-12-17 11:00:00.000Z',
};

const tank = {
  id: 'p1',
  system: 'nas',
  name: 'tank',
  display_name: '',
  health: 'DEGRADED',
  status: 'One or more devices are faulted.',
  size: 4.8e13,
  alloc: 3.4e13,
  free: 1.4e13,
  raw: false,
  scrub: { state: 'FINISHED', progress: 'scrub repaired 1.2M with 0 errors' },
  vdevs: [
    { name: 'raidz2-0', state: 'DEGRADED' },
    { name: 'sdc', state: 'FAULTED', readErrs: 14, checksumErrs: 112 },
  ],
  datasets: [{ name: 'tank/media', used: 2.1e13, avail: 1.4e13, mount: '/mnt/tank/media' }],
  details_updated: '2026-12-17 11:30:00.000Z',
  updated: '2026-12-17 11:59:00.000Z',
};

let ids = 0;

function setup(storage = new MemoryStorage()) {
  const transport = new StorageNetwork();
  const home = transport.network.addHub(HOME);
  home.addUser({ email: 'me@example.com', password: 'secret' });
  home.addSystem(system('nas'));
  home.addSystem(system('web'));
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
  const storageHealth = createStorageHealth({ core: hub, now: () => Date.now() });
  return { hub, home, transport, storage, storageHealth };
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

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 17, 12, 0, 0) });
});

afterEach(() => {
  jest.useRealTimers();
});

it('loads the disks and pools of the watched system as named values', async () => {
  const { hub, home, transport, storageHealth } = setup();
  transport.records.smart_devices.push(sda, { ...sda, id: 'd9', system: 'web' });
  transport.records.zfs_pools.push(tank);
  await connect(hub, home);

  const start = Date.now();
  const handle = storageHealth.watch('nas', () => {});
  await settle();

  const storage = handle.current();
  expect(storage.status).toBe('ready');
  expect(storage.confirmedAt).toBeGreaterThanOrEqual(start);
  expect(storage.confirmedAt).toBeLessThanOrEqual(Date.now());
  expect(transport.queries).toEqual(
    expect.arrayContaining([
      { collection: 'smart_devices', filter: "system='nas'" },
      { collection: 'zfs_pools', filter: "system='nas'" },
    ]),
  );
  expect(storage.disks).toHaveLength(1);
  const disk = storage.disks[0]!;
  expect(disk).toMatchObject({
    id: 'd1',
    systemId: 'nas',
    name: '/dev/sda',
    model: 'WDC WD140EFGX-68B0GN0',
    serial: 'ZLAC0B04',
    capacityBytes: 14e12,
    temperatureCelsius: 38,
    powerOnHours: 21877,
    // Zero means the disk did not report it.
    powerCycles: null,
    status: 'passed',
    statusWord: 'PASSED',
    updatedAt: Date.UTC(2026, 11, 17, 11, 0, 0),
  });
  expect(disk.attributes).toEqual([
    {
      id: 5,
      name: 'Reallocated_Sector_Ct',
      rawValue: 0,
      rawText: null,
      normalized: 100,
      worst: 100,
      threshold: 10,
      whenFailed: null,
    },
    {
      id: 9,
      name: 'Power_On_Hours',
      rawValue: 21877,
      rawText: '21877 (2y 6m)',
      normalized: 75,
      worst: 75,
      threshold: null,
      whenFailed: null,
    },
    {
      id: null,
      name: 'DataUnitsWritten',
      rawValue: 123,
      rawText: null,
      normalized: null,
      worst: null,
      threshold: null,
      whenFailed: null,
    },
    expect.objectContaining({ name: 'Current_Pending_Sector', whenFailed: 'FAILING_NOW' }),
  ]);

  expect(storage.pools).toEqual([
    {
      id: 'p1',
      systemId: 'nas',
      name: 'tank',
      kind: 'zfs',
      health: 'degraded',
      healthWord: 'DEGRADED',
      statusMessage: 'One or more devices are faulted.',
      sizeBytes: 4.8e13,
      usedBytes: 3.4e13,
      freeBytes: 1.4e13,
      raw: false,
      scrub: { state: 'FINISHED', progress: 'scrub repaired 1.2M with 0 errors', errors: 0 },
      devices: [
        {
          name: 'raidz2-0',
          health: 'degraded',
          healthWord: 'DEGRADED',
          readErrors: 0,
          writeErrors: 0,
          checksumErrors: 0,
        },
        {
          name: 'sdc',
          health: 'faulted',
          healthWord: 'FAULTED',
          readErrors: 14,
          writeErrors: 0,
          checksumErrors: 112,
        },
      ],
      datasets: [
        {
          name: 'tank/media',
          usedBytes: 2.1e13,
          availableBytes: 1.4e13,
          mountpoint: '/mnt/tank/media',
        },
      ],
      updatedAt: Date.UTC(2026, 11, 17, 11, 30, 0),
    },
  ]);
});

it('names Btrfs pools by their label and leaves out the free space of raw pools', async () => {
  const { hub, home, transport, storageHealth } = setup();
  transport.records.zfs_pools.push({
    id: 'p2',
    system: 'nas',
    name: 'b:6f1c',
    display_name: 'data',
    health: 'ONLINE',
    size: 8e12,
    alloc: 2e12,
    free: 6e12,
    raw: true,
    scrub: null,
    vdevs: null,
    datasets: null,
    details_updated: '',
    updated: '2026-12-17 11:59:00.000Z',
  });
  await connect(hub, home);
  const handle = storageHealth.watch('nas', () => {});
  await settle();

  expect(handle.current().pools[0]).toMatchObject({
    name: 'data',
    kind: 'btrfs',
    health: 'online',
    raw: true,
    freeBytes: null,
    scrub: null,
    devices: [],
    datasets: [],
    updatedAt: Date.UTC(2026, 11, 17, 11, 59, 0),
  });
});

it('follows live changes of the system, and only of that system', async () => {
  const { hub, home, transport, storageHealth } = setup();
  transport.records.smart_devices.push(sda);
  await connect(hub, home);
  let changes = 0;
  const handle = storageHealth.watch('nas', () => changes++);
  await settle();
  const subscribed = home.openStreams()[0]!.subscriptions;
  expect(subscribed.some((k) => k.startsWith('smart_devices/*?options='))).toBe(true);
  expect(subscribed.some((k) => k.startsWith('zfs_pools/*?options='))).toBe(true);

  const before = changes;
  home.emit('smart_devices', 'update', { ...sda, state: 'FAILED' });
  home.emit('zfs_pools', 'create', tank);
  home.emit('smart_devices', 'create', { ...sda, id: 'd9', system: 'web' });
  await settle();
  expect(changes).toBeGreaterThan(before);
  expect(handle.current().disks.map((d) => [d.id, d.status])).toEqual([['d1', 'failed']]);
  expect(handle.current().pools.map((p) => p.name)).toEqual(['tank']);

  home.emit('smart_devices', 'delete', sda);
  await settle();
  expect(handle.current().disks).toEqual([]);
});

it('subscribes only while a watch is active', async () => {
  const { hub, home, storageHealth } = setup();
  await connect(hub, home);
  const isSubscribed = () =>
    home.openStreams().some((s) => s.subscriptions.some((k) => k.startsWith('smart_devices/')));

  const handle = storageHealth.watch('nas', () => {}, { active: false });
  await settle();
  expect(isSubscribed()).toBe(false);

  handle.setActive(true);
  await settle();
  expect(isSubscribed()).toBe(true);

  handle.stop();
  await settle();
  expect(isSubscribed()).toBe(false);
});

it('shows saved data at once on the next visit, until the hub confirms it', async () => {
  const storage = new MemoryStorage();
  const first = setup(storage);
  first.transport.records.smart_devices.push(sda);
  first.transport.records.zfs_pools.push(tank);
  await connect(first.hub, first.home);
  const handle = first.storageHealth.watch('nas', () => {});
  await settle();
  const savedAt = handle.current().confirmedAt;
  expect(savedAt).not.toBeNull();
  handle.stop();
  first.storageHealth.dispose();

  await settle(60_000);
  // A new start with the same storage, before the hub answers.
  const second = setup(storage);
  const later = second.storageHealth.watch('nas', () => {});
  expect(later.current()).toMatchObject({ status: 'saved', confirmedAt: savedAt });
  expect(later.current().disks.map((d) => d.name)).toEqual(['/dev/sda']);
  expect(later.current().pools.map((p) => p.name)).toEqual(['tank']);
});

it('shows the disks when the hub refuses the pools', async () => {
  const { hub, home, transport, storageHealth } = setup();
  transport.records.smart_devices.push(sda);
  transport.refuse = ['zfs_pools'];
  await connect(hub, home);
  const handle = storageHealth.watch('nas', () => {});
  await settle();
  expect(handle.current()).toMatchObject({ status: 'ready', problem: null, pools: [] });
  expect(handle.current().disks).toHaveLength(1);
});

it('says why when the hub refuses both', async () => {
  const { hub, home, transport, storageHealth } = setup();
  transport.refuse = ['zfs_pools', 'smart_devices'];
  await connect(hub, home);
  const handle = storageHealth.watch('nas', () => {});
  await settle();
  expect(handle.current()).toMatchObject({ status: 'failed', problem: 'notFound' });
});

it('forgets the data of a removed hub, saved data included', async () => {
  const { hub, home, transport, storage, storageHealth } = setup();
  transport.records.smart_devices.push(sda);
  const saved = await connect(hub, home);
  const handle = storageHealth.watch('nas', () => {});
  await settle();
  expect([...storage.data.keys()].some((k) => k.includes('.storage.'))).toBe(true);

  await act(() => hub.removeHub(saved.id));
  await settle();
  expect([...storage.data.keys()].some((k) => k.includes('.storage.'))).toBe(false);
  expect(handle.current().disks).toEqual([]);
});

it(`keeps saved data of the ${CACHE_ENTRIES} systems shown last`, async () => {
  const { hub, home, storage, storageHealth } = setup();
  const saved = await connect(hub, home);
  const ids = Array.from({ length: CACHE_ENTRIES + 1 }, (_, i) => `s${i}`);
  for (const id of ids) {
    const handle = storageHealth.watch(id, () => {});
    await settle();
    handle.stop();
  }
  const kept = (id: string) => storage.data.has(storageKey(saved.id, id));
  expect(kept('s0')).toBe(false);
  expect(ids.slice(1).every(kept)).toBe(true);

  // Showing a system again makes it the most recent: the next one out is s2.
  const again = storageHealth.watch('s1', () => {});
  await settle();
  again.stop();
  const extra = storageHealth.watch('extra', () => {});
  await settle();
  extra.stop();
  expect(kept('s1')).toBe(true);
  expect(kept('s2')).toBe(false);
});

it('drops an answer of the previous hub after a hub switch, and shows the new one', async () => {
  const OTHER = 'https://other.example.com';
  const { hub, home, transport, storage, storageHealth } = setup();
  transport.records.smart_devices.push(sda);
  const other = transport.network.addHub(OTHER);
  other.addUser({ email: 'me@example.com', password: 'secret' });
  other.addSystem(system('nas'));
  transport.otherHubs.set(OTHER, {
    smart_devices: [{ ...sda, id: 'o1', name: '/dev/nvme0' }],
    zfs_pools: [],
  });
  const homeHub = await connect(hub, home);
  const result = await hub.signIn({ address: OTHER, email: 'me@example.com', password: 'secret' });
  if (result.status !== 'signedIn') throw new Error('sign-in failed');
  const otherHub = result.hub;
  act(() => hub.switchHub(homeHub.id));
  await settle();
  home.connectStreams();
  await settle();

  let release = () => {};
  transport.gate = new Promise((resolve) => (release = resolve));
  const handle = storageHealth.watch('nas', () => {});
  await settle();
  // The home hub's answer is out; switch before it arrives.
  act(() => hub.switchHub(otherHub.id));
  await settle();
  transport.gate = null;
  release();
  await settle();
  other.connectStreams();
  await settle();

  expect(handle.current().status).toBe('ready');
  expect(handle.current().disks.map((d) => d.name)).toEqual(['/dev/nvme0']);
  expect(storage.data.has(storageKey(homeHub.id, 'nas'))).toBe(false);
  expect(storage.data.has(storageKey(otherHub.id, 'nas'))).toBe(true);

  // Back on the home hub, its cancelled load left no failure behind.
  transport.gate = new Promise(() => {});
  act(() => hub.switchHub(homeHub.id));
  await settle();
  expect(handle.current()).toMatchObject({ status: 'loading', problem: null, disks: [] });
});

it('keeps showing its data when the hub signs the user out', async () => {
  const { hub, home, transport, storageHealth } = setup();
  transport.records.smart_devices.push(sda);
  await connect(hub, home);
  const first = storageHealth.watch('nas', () => {});
  await settle();
  const confirmedAt = first.current().confirmedAt;
  first.stop();

  // The token is no longer valid: the next load of this data is refused and cannot renew it.
  home.revokeTokens();
  transport.refuse = ['smart_devices', 'zfs_pools'];
  transport.refuseStatus = 401;
  const before = transport.queries.length;
  const handle = storageHealth.watch('nas', () => {});
  await settle(1_100);

  expect(transport.queries.length).toBeGreaterThan(before);
  expect(hub.getState().connection).toBe('signInRequired');
  expect(handle.current()).toMatchObject({ status: 'ready', problem: null, confirmedAt });
  expect(handle.current().disks.map((d) => d.name)).toEqual(['/dev/sda']);
});
