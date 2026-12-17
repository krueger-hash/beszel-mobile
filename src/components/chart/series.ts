/**
 * Chart geometry: gaps, stacking, downsampling and the pixel points of lines, areas and bars.
 * Plain functions over arrays so they can be tested and run once per data change.
 */
import { scale, type LinearScale } from './scale';

export type Value = number | null;

/** A record later than this many expected intervals after the previous one starts a new run. */
export const gapFactor = 1.5;

/**
 * Runs of consecutive present values, as [first, last] index pairs, inclusive. A missing value
 * or a pause between records longer than `expectedInterval * gapFactor` ends a run, so the chart
 * shows a hole there instead of a line across it.
 */
export function findRuns(
  times: readonly number[],
  values: readonly Value[],
  expectedInterval: number,
): [number, number][] {
  const runs: [number, number][] = [];
  let first = -1;
  const maxStep = expectedInterval * gapFactor;
  for (let i = 0; i < times.length; i++) {
    const present = values[i] !== null && values[i] !== undefined && Number.isFinite(values[i]);
    const broken = first >= 0 && times[i]! - times[i - 1]! > maxStep;
    if (first >= 0 && (!present || broken)) {
      runs.push([first, i - 1]);
      first = -1;
    }
    if (present && first < 0) first = i;
  }
  if (first >= 0) runs.push([first, times.length - 1]);
  return runs;
}

/**
 * True when the data has any hole: a missing value, a pause between records, or no records for
 * a while at the start or end of the shown time span.
 */
export function hasGaps(
  times: readonly number[],
  series: readonly (readonly Value[])[],
  expectedInterval: number,
  span?: { start: number; end: number },
): boolean {
  const maxStep = expectedInterval * gapFactor;
  return series.some((values) => {
    const runs = findRuns(times, values, expectedInterval);
    const first = runs[0];
    const last = runs.at(-1);
    if (!first || !last) return true;
    if (runs.length > 1 || first[0] > 0 || last[1] < times.length - 1) return true;
    if (!span) return false;
    return times[first[0]]! - span.start > maxStep || span.end - times[last[1]]! > maxStep;
  });
}

export interface Stacked {
  /** Top edge of each series. */
  tops: Value[][];
  /** Bottom edge of each series: zero for the first, the top of those below for the rest. */
  bases: number[][];
}

/**
 * Stacks series bottom up. A missing value leaves a hole in that series only; the series above
 * it sit on the ones below that have a value.
 */
export function stack(series: readonly (readonly Value[])[]): Stacked {
  const length = series[0]?.length ?? 0;
  const running = new Array<number>(length).fill(0);
  const tops: Value[][] = [];
  const bases: number[][] = [];
  for (const values of series) {
    bases.push(running.slice());
    tops.push(
      values.map((value, i) => {
        if (value === null || !Number.isFinite(value)) return null;
        running[i]! += value;
        return running[i]!;
      }),
    );
  }
  return { tops, bases };
}

/**
 * Indices to keep so a run of points fits `maxPoints`, chosen by largest triangle three buckets
 * (LTTB): it keeps peaks and dips that plain averaging would flatten. Each run is reduced on its
 * own so gaps stay where they are. Returns every index when nothing needs dropping.
 */
export function downsample(
  times: readonly number[],
  values: readonly Value[],
  runs: readonly [number, number][],
  maxPoints: number,
): number[] {
  const total = runs.reduce((sum, [a, b]) => sum + b - a + 1, 0);
  const keep: number[] = [];
  for (const [first, last] of runs) {
    const length = last - first + 1;
    const budget =
      total <= maxPoints ? length : Math.max(2, Math.round((length / total) * maxPoints));
    if (length <= budget || length < 3) {
      for (let i = first; i <= last; i++) keep.push(i);
      continue;
    }
    keep.push(first);
    const bucketSize = (length - 2) / (budget - 2);
    let previous = first;
    for (let bucket = 0; bucket < budget - 2; bucket++) {
      const start = first + 1 + Math.floor(bucket * bucketSize);
      const end = first + 1 + Math.floor((bucket + 1) * bucketSize);
      // The average of the next bucket is the third corner of the triangle.
      const nextStart = end;
      const nextEnd = Math.min(last + 1, first + 1 + Math.floor((bucket + 2) * bucketSize));
      let avgX = 0;
      let avgY = 0;
      const nextCount = Math.max(1, nextEnd - nextStart);
      for (let i = nextStart; i < nextStart + nextCount && i <= last; i++) {
        avgX += times[i]!;
        avgY += values[i]!;
      }
      avgX /= nextCount;
      avgY /= nextCount;
      let best = start;
      let bestArea = -1;
      for (let i = start; i < end && i <= last; i++) {
        const area = Math.abs(
          (times[previous]! - avgX) * (values[i]! - values[previous]!) -
            (times[previous]! - times[i]!) * (avgY - values[previous]!),
        );
        if (area > bestArea) {
          bestArea = area;
          best = i;
        }
      }
      keep.push(best);
      previous = best;
    }
    keep.push(last);
  }
  return keep;
}

export interface Point {
  x: number;
  y: number;
}

/** Pixel points of each run, using only the kept indices. */
export function runPoints(
  times: readonly number[],
  values: readonly Value[],
  runs: readonly [number, number][],
  kept: readonly number[],
  x: LinearScale,
  y: LinearScale,
): Point[][] {
  const keptSet = new Set(kept);
  return runs.map(([first, last]) => {
    const points: Point[] = [];
    for (let i = first; i <= last; i++) {
      if (!keptSet.has(i)) continue;
      points.push({ x: scale(x, times[i]!), y: scale(y, values[i]!) });
    }
    return points;
  });
}

/** Pixel points along the bottom edge of a stacked series, for closing its area. */
export function basePoints(
  times: readonly number[],
  base: readonly number[],
  [first, last]: readonly [number, number],
  kept: readonly number[],
  x: LinearScale,
  y: LinearScale,
): Point[] {
  const points: Point[] = [];
  for (const i of kept) {
    if (i < first || i > last) continue;
    points.push({ x: scale(x, times[i]!), y: scale(y, base[i]!) });
  }
  return points;
}

export interface Bar {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * One bar per present value, centred on its time. Bars take about 60 % of the space between
 * records, at least 1 dp, so 100 bars still read as bars on a phone.
 */
export function bars(
  times: readonly number[],
  values: readonly Value[],
  x: LinearScale,
  y: LinearScale,
  expectedInterval: number,
): Bar[] {
  const slot = Math.abs(scale(x, expectedInterval) - scale(x, 0));
  const plotWidth = Math.abs(x.range[1] - x.range[0]);
  const count = Math.max(1, times.length);
  const width = Math.max(1, Math.min(slot, plotWidth / count) * 0.6);
  const bottom = scale(y, Math.max(0, y.domain[0]));
  const result: Bar[] = [];
  values.forEach((value, i) => {
    if (value === null || !Number.isFinite(value)) return;
    const top = scale(y, value);
    const cx = scale(x, times[i]!);
    result.push({
      x: Math.min(Math.max(cx - width / 2, x.range[0]), x.range[1] - width),
      y: Math.min(top, bottom),
      width,
      height: Math.max(Math.abs(bottom - top), value > 0 ? 1 : 0),
    });
  });
  return result;
}

/** Index of the record nearest to `time`, by binary search over sorted times. -1 when empty. */
export function nearestIndex(times: readonly number[], time: number): number {
  'worklet';
  if (times.length === 0) return -1;
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! < time) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(times[lo - 1]! - time) <= Math.abs(times[lo]! - time)) return lo - 1;
  return lo;
}

/**
 * Lowest and highest present value across series, among the records from `start` to `end`. Null
 * when there are none.
 */
export function extent(
  series: readonly (readonly Value[])[],
  times: readonly number[] = [],
  start = -Infinity,
  end = Infinity,
): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const values of series) {
    for (let i = 0; i < values.length; i++) {
      const value = values[i]!;
      const time = times[i] ?? start;
      if (value === null || !Number.isFinite(value) || time < start || time > end) continue;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  return min <= max ? [min, max] : null;
}
