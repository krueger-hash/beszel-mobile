import { setFormatLocale } from '@/components/format';
import { testContainerPoint, testStatsPoint } from '@/hub/testing/history';
import { dark, seriesColors } from '@/theme/tokens';

import { buildCharts, reuseUnchanged } from './chart-specs';

const colors = { palette: dark, series: seriesColors.dark };
const GB = 1024 ** 3;

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

const keys = (charts: ReturnType<typeof buildCharts>) => charts.map((c) => c.key);

it('shows the basic charts of any system, in the web dashboard order', () => {
  const charts = buildCharts(
    [testStatsPoint({ time: 1 }), testStatsPoint({ time: 2 })],
    [],
    colors,
  );
  expect(keys(charts)).toEqual(['cpu', 'memory', 'disk', 'diskIo', 'network']);
  expect(charts.find((c) => c.key === 'memory')!.value).toBe('4 of 8 GB');
  expect(charts.find((c) => c.key === 'cpu')!.views.map((v) => v.key)).toEqual(['total']);
});

it('adds a chart for each kind of data the system reports, and only then', () => {
  const point = testStatsPoint({
    time: 1,
    cpuStates: { user: 5, system: 2, ioWait: 0, steal: 0, idle: 93, other: 0 },
    cpuCorePercents: [4, 8],
    swap: { totalBytes: 2 * GB, usedBytes: GB / 2 },
    loadAverage: [1, 2, 3],
    temperatures: { cpu: 50, nvme: 40 },
    fanRpms: { fan1: 900 },
    batteryPercent: 80,
    gpus: {
      '0': {
        name: 'RTX',
        usagePercent: 10,
        memoryUsedBytes: GB,
        memoryTotalBytes: 4 * GB,
        powerWatts: 50,
      },
    },
    extraDisks: {
      data: { totalBytes: 10 * GB, usedBytes: GB, readBytesPerSecond: 1, writeBytesPerSecond: 2 },
    },
  });
  const charts = buildCharts([point], [testContainerPoint(1, ['web', 'db'])], colors);
  expect(keys(charts)).toEqual([
    'cpu',
    'containerCpu',
    'memory',
    'containerMemory',
    'disk',
    'diskIo',
    'network',
    'containerNetwork',
    'swap',
    'load',
    'temperatures',
    'fans',
    'battery',
    'gpu:0',
    'gpuMemory:0',
    'gpuPower',
    'extraDisk:data',
    'extraDiskIo:data',
  ]);
  const cpu = charts[0]!;
  expect(cpu.views.map((v) => v.key)).toEqual(['total', 'states', 'cores']);
  expect(charts.find((c) => c.key === 'temperatures')!.views[0]!.view.yFit).toBe(true);
  expect(charts.find((c) => c.key === 'temperatures')!.value).toBe('50 °C');
});

it('leaves out swap that is never used', () => {
  const charts = buildCharts(
    [testStatsPoint({ time: 1, swap: { totalBytes: GB, usedBytes: 0 } })],
    [],
    colors,
  );
  expect(keys(charts)).not.toContain('swap');
});

it('has nothing to show without records', () => {
  expect(buildCharts([], [], colors)).toEqual([]);
});

describe('keeping unchanged charts', () => {
  it('keeps every chart object when nothing changed', () => {
    const points = [testStatsPoint({ time: 1 })];
    const first = buildCharts(points, [], colors);
    const again = reuseUnchanged(first, buildCharts(points, [], colors));
    expect(again.every((spec, i) => spec === first[i])).toBe(true);
  });

  it('replaces only the charts and series whose data changed', () => {
    const first = buildCharts([testStatsPoint({ time: 1 })], [], colors);
    const next = reuseUnchanged(
      first,
      buildCharts([testStatsPoint({ time: 1, cpuPercent: 90 })], [], colors),
    );
    const changed = next.filter((spec, i) => spec !== first[i]).map((spec) => spec.key);
    expect(changed).toEqual(['cpu']);
  });

  it('keeps an unchanged series inside a changed chart', () => {
    const point = testStatsPoint({ time: 1 });
    const first = buildCharts([point], [], colors);
    const moved = testStatsPoint({
      time: 1,
      network: { sentBytesPerSecond: 3000, receivedBytesPerSecond: 9999 },
    });
    const next = reuseUnchanged(first, buildCharts([moved], [], colors));
    const before = first.find((s) => s.key === 'network')!.views[0]!.view.series;
    const after = next.find((s) => s.key === 'network')!.views[0]!.view.series;
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });
});
