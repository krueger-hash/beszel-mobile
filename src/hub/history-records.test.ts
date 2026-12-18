import {
  RANGE_SPECS,
  formatHubTime,
  mapContainerRecords,
  mapStatsRecords,
  mergePoints,
  parseHubTime,
  toStatsPoint,
} from './history-records';

const GB = 1024 ** 3;
const MB = 1024 ** 2;

describe('mapping records', () => {
  it('reads a 0.21.2 record with byte fields', () => {
    const [point] = mapStatsRecords([
      {
        created: '2026-12-17 08:10:00.200Z',
        stats: {
          cpu: 13.86,
          cpub: [10.12, 4.14, 0.53, 0, 85.21],
          cpus: [13, 15],
          la: [4.55, 5.1, 4.72],
          mem: [128 * GB, 77 * GB, 31 * GB, 0],
          m: 1,
          mu: 1,
          mp: 60.59,
          swap: [8 * GB, 0.7 * GB],
          d: 94,
          du: 38.69,
          dp: 41.16,
          dio: [6610123, 9277347],
          b: [2363902, 2640329],
          ns: 1,
          nr: 1,
          t: { k10temp_tctl: 53.3, broken: 'hot' },
          f: { fan1: 980 },
          efs: { 'vm-images': { d: 3600, du: 1229.59, rb: 2231574, wb: 4495125 } },
          g: { '0': { n: 'NVIDIA GeForce RTX 3060', mu: 2355.43, mt: 12288, u: 13.72, p: 53.09 } },
          bat: [80, 3],
        },
      },
    ]);
    expect(point).toEqual({
      time: Date.UTC(2026, 11, 17, 8, 10, 0, 200),
      cpuPercent: 13.86,
      cpuStates: { user: 10.12, system: 4.14, ioWait: 0.53, steal: 0, idle: 85.21, other: 0 },
      cpuCorePercents: [13, 15],
      loadAverage: [4.55, 5.1, 4.72],
      memoryPercent: 60.59,
      memory: { totalBytes: 128 * GB, usedBytes: 77 * GB, cacheBytes: 31 * GB, zfsArcBytes: 0 },
      swap: { totalBytes: 8 * GB, usedBytes: 0.7 * GB },
      disk: { totalBytes: 94 * GB, usedBytes: 38.69 * GB, percent: 41.16 },
      diskIo: { readBytesPerSecond: 6610123, writeBytesPerSecond: 9277347 },
      network: { sentBytesPerSecond: 2363902, receivedBytesPerSecond: 2640329 },
      temperatures: { k10temp_tctl: 53.3 },
      fanRpms: { fan1: 980 },
      extraDisks: {
        'vm-images': {
          totalBytes: 3600 * GB,
          usedBytes: 1229.59 * GB,
          readBytesPerSecond: 2231574,
          writeBytesPerSecond: 4495125,
        },
      },
      gpus: {
        '0': {
          name: 'NVIDIA GeForce RTX 3060',
          usagePercent: 13.72,
          memoryUsedBytes: 2355.43 * MB,
          memoryTotalBytes: 12288 * MB,
          powerWatts: 53.09,
        },
      },
      batteryPercent: 80,
      batteryPercents: null,
    });
  });

  it('falls back to the GB and MB fields of records from before 0.21.1', () => {
    const point = toStatsPoint(0, { m: 16, mu: 8, mb: 2, mz: 1, s: 4, su: 1, ns: 2, nr: 3 })!;
    expect(point.memory).toEqual({
      totalBytes: 16 * GB,
      usedBytes: 8 * GB,
      cacheBytes: 2 * GB,
      zfsArcBytes: 1 * GB,
    });
    expect(point.swap).toEqual({ totalBytes: 4 * GB, usedBytes: 1 * GB });
    expect(point.network).toEqual({ sentBytesPerSecond: 2 * MB, receivedBytesPerSecond: 3 * MB });
  });

  it('leaves out what a system does not report', () => {
    const point = toStatsPoint(0, { cpu: 5, swap: [0, 0] })!;
    expect(point.swap).toBeNull();
    expect(point.memory).toBeNull();
    expect(point.temperatures).toBeNull();
    expect(point.gpus).toBeNull();
    expect(point.cpuStates).toBeNull();
    expect(toStatsPoint(0, null)).toBeNull();
  });

  it('skips records without a readable time', () => {
    expect(mapStatsRecords([{ created: 'soon', stats: {} }, { stats: {} }])).toEqual([]);
  });

  it('reads containers by name, memory in MB and traffic in bytes', () => {
    const [point] = mapContainerRecords([
      {
        created: '2026-12-17 21:00:59.641Z',
        stats: [
          { n: 'jellyfin', c: 3.11, m: 1495, b: [2705360, 1783355] },
          { n: 'old', c: 1, m: 10, ns: 1, nr: 2 },
          { c: 4 },
        ],
      },
    ]);
    expect(point!.containers).toEqual({
      jellyfin: {
        cpuPercent: 3.11,
        memoryBytes: 1495 * MB,
        sentBytesPerSecond: 2705360,
        receivedBytesPerSecond: 1783355,
      },
      old: {
        cpuPercent: 1,
        memoryBytes: 10 * MB,
        sentBytesPerSecond: MB,
        receivedBytesPerSecond: 2 * MB,
      },
    });
  });

  it('writes and reads hub times', () => {
    const time = Date.UTC(2026, 0, 2, 3, 4, 5, 600);
    expect(formatHubTime(time)).toBe('2026-01-02 03:04:05');
    expect(parseHubTime('2026-01-02 03:04:05.600Z')).toBe(time);
    expect(parseHubTime(time)).toBe(time);
  });
});

describe('merging points', () => {
  const HOUR = 3_600_000;
  const now = 100 * HOUR;
  const at = (time: number, value = 0) => ({ time, value });

  it('sorts, keeps the newer copy of a time and drops what is older than the range', () => {
    const merged = mergePoints(
      [at(now - 2 * HOUR), at(now - 120_000, 1), at(now - 60_000)],
      [at(now - 120_000, 2), at(now)],
      '1h',
      now,
    );
    expect(merged).toEqual([at(now - 120_000, 2), at(now - 60_000), at(now)]);
  });

  it('keeps at most the range cap, newest last', () => {
    const many = Array.from({ length: 200 }, (_, i) => at(now - i * 1000));
    const merged = mergePoints([], many, '1h', now);
    expect(merged).toHaveLength(RANGE_SPECS['1h'].cap);
    expect(merged.at(-1)!.time).toBe(now);
  });

  it('sizes each range for its records', () => {
    expect(RANGE_SPECS['1m'].cap).toBe(64);
    expect(RANGE_SPECS['1h'].type).toBe('1m');
    expect(RANGE_SPECS['30d']).toMatchObject({ type: '480m', cap: 94 });
  });
});
