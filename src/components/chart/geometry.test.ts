import { decimalsForStep, formatBytesTick, formatPercentTick, setFormatLocale } from '../format';
import { describeChart } from './describe';
import { invert, niceStepAtLeast, niceTicks, scale } from './scale';
import { chartModel } from './model';
import { readoutLines, readoutSlots } from './readout';
import {
  bars,
  downsample,
  extent,
  findRuns,
  hasGaps,
  nearestIndex,
  runPoints,
  stack,
} from './series';
import { formatTimeTick, timeTicks } from './time-ticks';

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

const MINUTE = 60_000;

describe('scale', () => {
  const s = { domain: [0, 100], range: [200, 0] } as const;

  it('maps and inverts', () => {
    expect(scale(s, 25)).toBe(150);
    expect(invert(s, 150)).toBe(25);
  });

  it('centres a flat domain', () => {
    expect(scale({ domain: [5, 5], range: [0, 10] }, 5)).toBe(5);
  });
});

describe('niceTicks', () => {
  it('picks round steps and widens the domain to them', () => {
    expect(niceTicks(0, 87).values).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(0, 47).values).toEqual([0, 20, 40, 60]);
    expect(niceTicks(0, 0.37).values).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
  });

  it('never exceeds the interval budget', () => {
    for (const max of [1, 7, 13, 99, 101, 333, 999, 1234, 98765]) {
      const { values } = niceTicks(0, max, { maxIntervals: 4 });
      expect(values.length - 1).toBeLessThanOrEqual(4);
      expect(values.at(-1)).toBeGreaterThanOrEqual(max);
    }
  });

  it('gives a flat or empty series a usable domain', () => {
    expect(niceTicks(0, 0).values).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(42, 42).values.at(0)).toBe(0);
    expect(niceTicks(42, 42).values.at(-1)).toBeGreaterThanOrEqual(42);
  });

  it('steps bytes in round amounts of the display unit', () => {
    const MB = 1024 ** 2;
    expect(niceTicks(0, 600 * MB, { binary: true }).values.map((v) => v / MB)).toEqual([
      0, 200, 400, 600,
    ]);
    expect(niceStepAtLeast(30 * MB, MB)).toBe(50 * MB);
  });

  it('steps to 1024 where 1000 of a unit would show as the next unit', () => {
    const KB = 1024;
    const ticks = niceTicks(0, 900 * KB, { binary: true });
    expect(ticks.values.map((v) => v / KB)).toEqual([0, 256, 512, 768, 1024]);
    expect(ticks.values.slice(1).map((v) => formatBytesTick(v, ticks.step))).toEqual([
      '0.25 MB',
      '0.5 MB',
      '0.75 MB',
      '1 MB',
    ]);
  });

  it('labels a byte axis in one unit with short numbers, whatever its top value', () => {
    const labels = (max: number, maxIntervals = 4) => {
      const { values, step } = niceTicks(0, max, { binary: true, maxIntervals });
      return values.slice(1).map((v) => formatBytesTick(v, step));
    };
    expect(labels(80)).toEqual(['20 B', '40 B', '60 B', '80 B']);
    expect(labels(300)).toEqual(['0.1 KB', '0.2 KB', '0.3 KB']);
    expect(labels(1020 * 1024)).toEqual(['0.25 MB', '0.5 MB', '0.75 MB', '1 MB']);
    for (let max = 1; max < 1024 ** 4; max *= 1.07) {
      for (const intervals of [1, 2, 3, 4]) {
        const texts = labels(max, intervals);
        expect(new Set(texts.map((t) => t.split(' ')[1])).size).toBe(1);
        expect(new Set(texts).size).toBe(texts.length);
        for (const text of texts) expect(text.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it('fits the data when asked, instead of starting at zero', () => {
    const { values } = niceTicks(52, 64, { fit: true });
    expect(values[0]).toBeGreaterThan(40);
    expect(values.at(-1)).toBeGreaterThanOrEqual(64);
    const flat = niceTicks(58, 58, { fit: true }).values;
    expect(flat[0]).toBeLessThan(58);
    expect(flat.at(-1)).toBeGreaterThan(58);
  });
});

describe('tick labels', () => {
  it('derive precision from the step', () => {
    expect(decimalsForStep(5)).toBe(0);
    expect(decimalsForStep(2.5)).toBe(1);
    expect(decimalsForStep(0.25)).toBe(2);
    const { values, step } = niceTicks(0, 0.9);
    expect(values.slice(1).map((v) => formatPercentTick(v, step))).toEqual([
      '0.25%',
      '0.5%',
      '0.75%',
      '1%',
    ]);
  });
});

describe('findRuns', () => {
  const times = [0, 1, 2, 3, 4, 5, 9, 10].map((m) => m * MINUTE);

  it('breaks at missing values and at long pauses between records', () => {
    const values = [1, 2, null, 4, 5, 6, 7, 8];
    expect(findRuns(times, values, MINUTE)).toEqual([
      [0, 1],
      [3, 5],
      [6, 7],
    ]);
  });

  it('returns nothing when every value is missing', () => {
    expect(findRuns([0, MINUTE], [null, null], MINUTE)).toEqual([]);
  });
});

describe('stack', () => {
  it('stacks series bottom up and keeps holes to their own series', () => {
    const { tops, bases } = stack([
      [1, 2, 3],
      [10, null, 10],
    ]);
    expect(tops).toEqual([
      [1, 2, 3],
      [11, null, 13],
    ]);
    expect(bases[1]).toEqual([1, 2, 3]);
  });
});

describe('downsample', () => {
  const times = Array.from({ length: 1000 }, (_, i) => i * MINUTE);
  const values = times.map((_, i) => (i === 500 ? 100 : Math.sin(i / 50)));

  it('keeps every point when they fit', () => {
    expect(downsample(times.slice(0, 80), values.slice(0, 80), [[0, 79]], 200)).toHaveLength(80);
  });

  it('reduces to the budget and keeps a spike', () => {
    const kept = downsample(times, values, [[0, 999]], 100);
    expect(kept).toHaveLength(100);
    expect(kept).toContain(500);
    expect(kept[0]).toBe(0);
    expect(kept.at(-1)).toBe(999);
  });

  it('reduces each run on its own', () => {
    const kept = downsample(
      times,
      values,
      [
        [0, 399],
        [600, 999],
      ],
      100,
    );
    expect(kept.every((i) => i < 400 || i >= 600)).toBe(true);
    expect(kept).toContain(399);
    expect(kept).toContain(600);
  });
});

describe('runPoints', () => {
  it('maps kept indices of each run to pixels', () => {
    const x = { domain: [0, 2], range: [0, 100] } as const;
    const y = { domain: [0, 10], range: [50, 0] } as const;
    const points = runPoints([0, 1, 2], [0, 5, 10], [[0, 2]], [0, 1, 2], x, y);
    expect(points).toEqual([
      [
        { x: 0, y: 50 },
        { x: 50, y: 25 },
        { x: 100, y: 0 },
      ],
    ]);
  });
});

describe('bars', () => {
  it('skips missing values and keeps bars inside the plot', () => {
    const x = { domain: [0, 10 * MINUTE], range: [0, 100] } as const;
    const y = { domain: [0, 100], range: [80, 0] } as const;
    const times = Array.from({ length: 11 }, (_, i) => i * MINUTE);
    const values = times.map((_, i) => (i === 3 ? null : 50));
    const result = bars(times, values, x, y, MINUTE);
    expect(result).toHaveLength(10);
    expect(result[0]!.x).toBeGreaterThanOrEqual(0);
    expect(result.at(-1)!.x + result.at(-1)!.width).toBeLessThanOrEqual(100);
    expect(result[0]!.height).toBe(40);
  });
});

describe('nearestIndex', () => {
  it('finds the closest record', () => {
    const times = [0, 10, 20, 30];
    expect(nearestIndex(times, -5)).toBe(0);
    expect(nearestIndex(times, 14)).toBe(1);
    expect(nearestIndex(times, 16)).toBe(2);
    expect(nearestIndex(times, 99)).toBe(3);
    expect(nearestIndex([], 5)).toBe(-1);
  });
});

describe('extent', () => {
  it('ignores missing values', () => {
    expect(extent([[null, 3, 1], [7]])).toEqual([1, 7]);
    expect(extent([[null]])).toBeNull();
  });
});

describe('timeTicks', () => {
  it('lands on round local times', () => {
    const start = new Date(2026, 2, 20, 9, 3).getTime();
    const end = new Date(2026, 2, 20, 10, 3).getTime();
    expect(timeTicks(start, end, 3).map((t) => formatTimeTick(t, '1h'))).toEqual([
      '09:20',
      '09:40',
      '10:00',
    ]);
    expect(timeTicks(start, end, 4).map((t) => formatTimeTick(t, '1h'))).toEqual([
      '09:15',
      '09:30',
      '09:45',
      '10:00',
    ]);
  });

  it('uses local midnights and dates for long ranges', () => {
    const start = new Date(2026, 2, 1, 15, 0).getTime();
    const end = new Date(2026, 2, 8, 15, 0).getTime();
    const ticks = timeTicks(start, end, 4);
    expect(ticks.map((t) => formatTimeTick(t, '1w'))).toEqual(['2 Mar', '4 Mar', '6 Mar', '8 Mar']);
    expect(ticks.every((t) => new Date(t).getHours() === 0)).toBe(true);
  });

  it('shows seconds for the one minute range', () => {
    expect(formatTimeTick(new Date(2026, 2, 20, 9, 3, 15).getTime(), '1m')).toBe('09:03:15');
  });
});

describe('describeChart', () => {
  const times = [0, 1, 2, 3].map((m) => m * MINUTE);
  const formatValue = (v: number) => `${v}%`;

  it('speaks the range and values', () => {
    expect(
      describeChart({
        title: 'CPU',
        range: '1h',
        times,
        series: [{ label: 'CPU', values: [12, 88, 40, 47] }],
        formatValue,
      }),
    ).toBe('CPU, last hour. lowest 12%, highest 88%, latest 47%.');
  });

  it('names each series and mentions missing data', () => {
    const text = describeChart({
      title: 'Network',
      range: '1h',
      times,
      series: [
        { label: 'Sent', values: [1, null, 3, 4] },
        { label: 'Received', values: [5, 6, 7, 8] },
      ],
      formatValue,
    });
    expect(text).toContain('Sent: lowest 1%');
    expect(text).toContain('Received: lowest 5%');
    expect(text).toContain('Some data is missing.');
  });

  it('says when there is no data', () => {
    expect(describeChart({ title: 'CPU', range: '1h', times: [], series: [], formatValue })).toBe(
      'CPU, last hour. No data.',
    );
  });
});

describe('hasGaps', () => {
  const times = [10, 11, 12, 13].map((m) => m * MINUTE);
  const values = [1, 2, 3, 4];

  it('counts missing records at either end of the shown span', () => {
    expect(hasGaps(times, [values], MINUTE, { start: 10 * MINUTE, end: 13 * MINUTE })).toBe(false);
    expect(hasGaps(times, [values], MINUTE, { start: 0, end: 13 * MINUTE })).toBe(true);
    expect(hasGaps(times, [values], MINUTE, { start: 10 * MINUTE, end: 60 * MINUTE })).toBe(true);
  });
});

describe('chartModel', () => {
  const base = {
    kind: 'line' as const,
    range: '1h' as const,
    stacked: false,
    area: false,
    plot: { left: 0, top: 0, right: 300, bottom: 100 },
    maxXTicks: 4,
    maxYIntervals: 4,
  };
  const end = new Date(2026, 2, 20, 10, 0).getTime();
  const start = end - 60 * MINUTE;

  it('has nothing to draw without a present value', () => {
    expect(chartModel({ ...base, times: [], series: [], start, end })).toBeNull();
    expect(chartModel({ ...base, times: [end], series: [[null]], start, end })).toBeNull();
  });

  it('ignores records outside the span, so old saved data is no data', () => {
    const old = start - 5 * MINUTE;
    expect(chartModel({ ...base, times: [old], series: [[5]], start, end })).toBeNull();
    const model = chartModel({ ...base, times: [old, end], series: [[900, 4]], start, end })!;
    expect(model.y.domain[1]).toBeLessThan(10);
  });

  it('spans the whole range, not just the records', () => {
    const times = [end - 10 * MINUTE, end - 5 * MINUTE];
    const model = chartModel({ ...base, times, series: [[10, 20]], start, end })!;
    expect(model.x.domain).toEqual([start, end]);
    expect(model.pointX[0]).toBeCloseTo(250);
    expect(model.xTicks.map((t) => formatTimeTick(t, '1h'))).toEqual([
      '09:00',
      '09:20',
      '09:40',
      '10:00',
    ]);
  });

  it('fits the value axis when asked', () => {
    const times = [end - 2 * MINUTE, end - MINUTE];
    const model = chartModel({ ...base, times, series: [[55, 61]], start, end, yFit: true })!;
    expect(model.y.domain[0]).toBeGreaterThan(40);
  });
});

describe('readoutLines', () => {
  it('uses plain spaces, since the chart font has no narrow or no-break space', () => {
    const lines = readoutLines(
      '8:17\u202fPM',
      [{ label: 'CPU', values: [4] }],
      0,
      (v) => `${v}\u00a0%`,
    );
    expect(lines.map((l) => l.text)).toEqual(['8:17 PM', '4 %']);
  });

  const format = (v: number) => `${v}`;

  it('shows the time and every series when they fit', () => {
    const series = [
      { label: 'Sent', values: [1] },
      { label: 'Received', values: [null] },
    ];
    expect(readoutLines('09:42', series, 0, format)).toEqual([
      { text: '09:42', series: -1 },
      { text: 'Sent 1', series: 0 },
      { text: 'Received –', series: 1 },
    ]);
  });

  it('names the largest values and counts the rest', () => {
    const series = Array.from({ length: 20 }, (_, i) => ({ label: `app-${i}`, values: [i] }));
    const lines = readoutLines('09:42', series, 0, format, 5);
    expect(lines.map((l) => l.text)).toEqual([
      '09:42',
      'app-19 19',
      'app-18 18',
      'app-17 17',
      'app-16 16',
      'app-15 15',
      'and 15 more',
    ]);
    expect(readoutSlots(20, 5)).toBe(lines.length);
    expect(readoutSlots(2, 5)).toBe(3);
  });
});
