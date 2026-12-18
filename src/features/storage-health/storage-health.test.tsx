import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { setFormatLocale } from '@/components/format';
import {
  hubDouble,
  storageHealthDouble,
  testDisk,
  testDiskAttribute,
  testPool,
  testSavedHub,
  testSystem,
} from '@/hub/testing';

import { DiskDetail } from './disk-detail';
import { PoolDetail } from './pool-detail';
import { StorageSections } from './storage-sections';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
const mockStack = {
  index: 1,
  routes: [{ name: '(tabs)' }, { name: 'disk/[id]', params: { id: 'd3', system: 'nas' } }] as {
    name: string;
    params?: object;
  }[],
};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useIsFocused: () => true,
  useNavigation: () => ({ getState: () => mockStack }),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

const now = Date.now();

const sda = testDisk({ id: 'd1', systemId: 'nas', name: '/dev/sda', model: 'WDC WD140EFGX' });
const sdc = testDisk({
  id: 'd3',
  systemId: 'nas',
  name: '/dev/sdc',
  model: 'ST14000NM001G',
  serial: 'ZL126D1B',
  firmware: 'SN04',
  capacityBytes: 14e12,
  temperatureCelsius: 44,
  powerOnHours: 38_412,
  powerCycles: 58,
  type: 'sat',
  status: 'failed',
  statusWord: 'FAILED',
  attributes: [
    testDiskAttribute({
      id: 5,
      name: 'Reallocated_Sector_Ct',
      rawValue: 1_208,
      normalized: 2,
      worst: 2,
      threshold: 10,
      whenFailed: 'FAILING_NOW',
    }),
    testDiskAttribute({
      id: 9,
      name: 'Power_On_Hours',
      rawValue: 38_412,
      rawText: '38412 (4y 4m)',
      normalized: 56,
      worst: 56,
      threshold: null,
    }),
    testDiskAttribute({
      id: null,
      name: 'DataUnitsWritten',
      rawValue: 2_000_000,
      normalized: null,
      worst: null,
      threshold: null,
    }),
  ],
});
const emmc = testDisk({
  id: 'd2',
  systemId: 'nas',
  name: '/dev/mmcblk0',
  status: 'warning',
  statusWord: 'WARNING',
});

const fastpool = testPool({ id: 'p1', systemId: 'nas', name: 'fastpool' });
const tank = testPool({
  id: 'p2',
  systemId: 'nas',
  name: 'tank',
  health: 'degraded',
  healthWord: 'DEGRADED',
  statusMessage: 'One or more devices are faulted in response to persistent errors.',
  sizeBytes: 48e12,
  usedBytes: 34e12,
  freeBytes: 14e12,
  scrub: {
    state: 'FINISHED',
    progress: 'scrub repaired 1.2M in 09:41:12 with 0 errors',
    errors: 0,
  },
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
    { name: 'tank/media', usedBytes: 21e12, availableBytes: 14e12, mountpoint: '/mnt/tank/media' },
  ],
});

beforeEach(() => {
  hubDouble.reset();
  storageHealthDouble.reset();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  mockStack.index = 1;
  mockStack.routes = [
    { name: '(tabs)' },
    { name: 'disk/[id]', params: { id: 'd3', system: 'nas' } },
  ];
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    dataTime: now,
    systems: [testSystem({ id: 'nas', name: 'nas-01' })],
  });
});

describe('the sections on a system', () => {
  it('take no space on a system without disks or pools', async () => {
    storageHealthDouble.set('nas', { status: 'ready', confirmedAt: now });
    const view = await render(<StorageSections systemId="nas" />);
    expect(view.toJSON()).toBeNull();
  });

  it('take no space while nothing is known yet', async () => {
    const view = await render(<StorageSections systemId="nas" />);
    expect(view.toJSON()).toBeNull();
  });

  it('show failing and degraded items first, and say their state in words', async () => {
    storageHealthDouble.set('nas', {
      status: 'ready',
      confirmedAt: now,
      disks: [sda, emmc, sdc],
      pools: [fastpool, tank],
    });
    await render(<StorageSections systemId="nas" />);

    expect(screen.getByRole('header', { name: 'Storage pools' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Disks' })).toBeOnTheScreen();
    const rows = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(rows.map((r) => r.split(',')[0])).toEqual([
      'tank',
      'fastpool',
      '/dev/sdc',
      '/dev/mmcblk0',
      '/dev/sda',
    ]);
    expect(rows[0]).toContain('Degraded');
    expect(rows[0]).toContain('30.9 of 43.7 TB used');
    expect(rows[2]).toContain('Failed');
    expect(rows[3]).toContain('Warning');
    expect(rows[4]).toContain('Passed');
  });

  it('only one section when the system has only disks', async () => {
    storageHealthDouble.set('nas', { status: 'ready', confirmedAt: now, disks: [sda] });
    await render(<StorageSections systemId="nas" />);
    expect(screen.queryByRole('header', { name: 'Storage pools' })).toBeNull();
    expect(screen.getByRole('header', { name: 'Disks' })).toBeOnTheScreen();
  });

  it('open a disk or a pool with its system', async () => {
    storageHealthDouble.set('nas', { status: 'ready', disks: [sda], pools: [tank] });
    await render(<StorageSections systemId="nas" />);
    await fireEvent.press(screen.getByRole('button', { name: /^\/dev\/sda/ }));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/disk/[id]',
      params: { id: 'd1', system: 'nas' },
    });
    await fireEvent.press(screen.getByRole('button', { name: /^tank/ }));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/storage-pool/[id]',
      params: { id: 'p2', system: 'nas' },
    });
  });

  it('stay live only while active', async () => {
    const view = await render(<StorageSections systemId="nas" active={false} />);
    expect(storageHealthDouble.watching()).toEqual([{ systemId: 'nas', active: false }]);
    await view.rerender(<StorageSections systemId="nas" active />);
    expect(storageHealthDouble.watching()).toEqual([{ systemId: 'nas', active: true }]);
  });
});

describe('a disk', () => {
  it('shows its verdict, facts and every attribute, failing ones marked', async () => {
    storageHealthDouble.set('nas', { status: 'ready', confirmedAt: now, disks: [sdc] });
    await render(<DiskDetail systemId="nas" diskId="d3" />);

    expect(screen.getByRole('header', { name: '/dev/sdc' })).toBeOnTheScreen();
    expect(screen.getByText('S.M.A.R.T. self-assessment: Failed')).toBeOnTheScreen();
    expect(screen.getByText('Failing attributes: Reallocated_Sector_Ct')).toBeOnTheScreen();
    for (const value of [
      'ST14000NM001G',
      'ZL126D1B',
      'SN04',
      '12.7 TB',
      '44 °C',
      '38,412 h (1,600 days)',
      '58',
      'SAT',
    ]) {
      expect(screen.getByText(value)).toBeOnTheScreen();
    }
    expect(screen.getByRole('link', { name: 'System: nas-01' })).toBeOnTheScreen();

    expect(screen.getByText('1,208')).toBeOnTheScreen();
    expect(screen.getByText('ID 5 · Normalized 2 · Worst 2 · Threshold 10')).toBeOnTheScreen();
    expect(screen.getByText('Failing: FAILING_NOW')).toBeOnTheScreen();
    expect(screen.getByText('38412 (4y 4m)')).toBeOnTheScreen();
    // NVMe data units of 512,000 bytes.
    expect(screen.getByText('954 GB')).toBeOnTheScreen();
    expect(screen.queryByText(/Saved data/)).toBeNull();
  });

  it('goes back to its system when opened from it, and opens the system otherwise', async () => {
    storageHealthDouble.set('nas', { status: 'ready', disks: [sdc] });
    const view = await render(<DiskDetail systemId="nas" diskId="d3" />);
    const link = () => screen.getByRole('link', { name: 'System: nas-01' });

    // A deep link: nothing of this system below.
    await fireEvent.press(link());
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/system/[id]',
      params: { id: 'nas' },
    });
    expect(router.back).not.toHaveBeenCalled();

    // Opened from another system's screen: still opens this one.
    mockStack.routes = [
      { name: '(tabs)' },
      { name: 'system/[id]', params: { id: 'web' } },
      { name: 'disk/[id]', params: { id: 'd3', system: 'nas' } },
    ];
    mockStack.index = 2;
    await fireEvent.press(link());
    expect(router.push).toHaveBeenCalledTimes(2);

    // Opened from this system's screen: back, not a second copy.
    mockStack.routes[1] = { name: 'system/[id]', params: { id: 'nas' } };
    await view.rerender(<DiskDetail systemId="nas" diskId="d3" />);
    await fireEvent.press(link());
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  it('marks saved data with its age while the hub cannot be reached', async () => {
    hubDouble.set({ connection: 'unreachable' });
    storageHealthDouble.set('nas', {
      status: 'saved',
      confirmedAt: now - 5 * 60_000,
      disks: [sda],
    });
    await render(<DiskDetail systemId="nas" diskId="d1" />);
    expect(screen.getByText('Saved data from 5 min ago')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: '/dev/sda' })).toBeOnTheScreen();
  });

  it('loads, then says when the disk is gone', async () => {
    const view = await render(<DiskDetail systemId="nas" diskId="d9" />);
    expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
    storageHealthDouble.set('nas', { status: 'ready', confirmedAt: now, disks: [sda] });
    await view.rerender(<DiskDetail systemId="nas" diskId="d9" />);
    expect(screen.getByText('This disk is gone')).toBeOnTheScreen();
  });

  it('says why when the hub refuses, or cannot be reached', async () => {
    storageHealthDouble.set('nas', { status: 'failed', problem: 'forbidden' });
    const view = await render(<DiskDetail systemId="nas" diskId="d1" />);
    expect(screen.getByText("Can't load this data")).toBeOnTheScreen();

    storageHealthDouble.reset();
    hubDouble.set({ connection: 'unreachable' });
    await view.rerender(<DiskDetail systemId="nas" diskId="d1" />);
    expect(screen.getByText("Can't reach this hub")).toBeOnTheScreen();
  });
});

describe('a storage pool', () => {
  it('shows health, use, scrub, devices with their errors, and datasets', async () => {
    storageHealthDouble.set('nas', { status: 'ready', confirmedAt: now, pools: [tank] });
    await render(<PoolDetail systemId="nas" poolId="p2" />);

    expect(screen.getByRole('header', { name: 'tank' })).toBeOnTheScreen();
    expect(screen.getByText('Health: Degraded')).toBeOnTheScreen();
    expect(screen.getByText('43.7 TB')).toBeOnTheScreen();
    expect(screen.getByText('30.9 TB')).toBeOnTheScreen();
    expect(screen.getAllByText('12.7 TB').length).toBeGreaterThan(0);
    expect(screen.getByText(/One or more devices are faulted/)).toBeOnTheScreen();
    expect(screen.getByText('FINISHED')).toBeOnTheScreen();
    expect(screen.getByText(/scrub repaired 1.2M/)).toBeOnTheScreen();

    const sdcRow = screen.getByText('sdc').parent!.parent!;
    expect(within(sdcRow).getByText('Faulted')).toBeOnTheScreen();
    expect(screen.getByText('Errors: 14 read, 0 write, 112 checksum')).toBeOnTheScreen();
    expect(screen.getByText('tank/media')).toBeOnTheScreen();
    expect(screen.getByText('19.1 TB used, 12.7 TB available')).toBeOnTheScreen();
    expect(screen.getByText('/mnt/tank/media')).toBeOnTheScreen();
  });

  it('marks raw sizes and leaves out free space for raw pools', async () => {
    const raw = testPool({
      id: 'p3',
      systemId: 'nas',
      name: 'data',
      kind: 'btrfs',
      raw: true,
      freeBytes: null,
    });
    storageHealthDouble.set('nas', { status: 'ready', pools: [raw] });
    await render(<PoolDetail systemId="nas" poolId="p3" />);
    expect(screen.getByText('Btrfs')).toBeOnTheScreen();
    expect(screen.getByText('1.82 TB (raw)')).toBeOnTheScreen();
    expect(screen.queryByText('Free')).toBeNull();
    expect(
      screen.getByText('Physical device space. The usable capacity is unknown.'),
    ).toBeOnTheScreen();
  });

  it('says when the pool is gone', async () => {
    storageHealthDouble.set('nas', { status: 'ready', pools: [] });
    await render(<PoolDetail systemId="nas" poolId="p2" />);
    expect(screen.getByText('This storage pool is gone')).toBeOnTheScreen();
  });
});
