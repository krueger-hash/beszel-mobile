import { timeRangeInfo, type TimeRange } from '../time-range';
import { niceTicks, scale, type LinearScale } from './scale';
import {
  bars,
  basePoints,
  downsample,
  extent,
  findRuns,
  runPoints,
  stack,
  type Bar,
  type Point,
  type Value,
} from './series';
import { timeTicks } from './time-ticks';

export interface ChartModelInput {
  kind: 'line' | 'bar';
  times: readonly number[];
  series: readonly (readonly Value[])[];
  range: TimeRange;
  stacked: boolean;
  area: boolean;
  /** Plot rectangle in canvas pixels. */
  plot: { left: number; top: number; right: number; bottom: number };
  /** The time span shown. Records outside it fall off the edges. */
  start: number;
  end: number;
  yMin?: number;
  yMax?: number;
  /** Fit the value axis to the data instead of starting it at zero. */
  yFit?: boolean;
  binary?: boolean;
  /** Overrides the range's expected time between records. */
  expectedInterval?: number;
  maxXTicks: number;
  maxYIntervals: number;
}

export interface ChartModel {
  x: LinearScale;
  y: LinearScale;
  xTicks: number[];
  yTicks: number[];
  /** Distance between value ticks, for choosing label precision. */
  yStep: number;
  /** Per series, per run: the line through the kept points. */
  lines: Point[][][];
  /** Per series, per run: the area between the line and its base. */
  areas: { top: Point[]; base: Point[] }[][];
  /** Per series: one rectangle per present value. */
  bars: Bar[][];
  /** Per record: its x in pixels. */
  pointX: number[];
  /** Per series, per record: the top of its value in pixels, NaN when missing. */
  pointY: number[][];
}

/**
 * Everything a chart draws, in pixels, computed once per data or size change. Null when no
 * series has a value in the time span: the chart then shows a message, not an empty grid.
 */
export function chartModel(input: ChartModelInput): ChartModel | null {
  const { kind, times, series, range, plot } = input;
  const expectedInterval = Math.max(
    timeRangeInfo[range].expectedInterval,
    input.expectedInterval ?? 0,
  );
  const stacked = input.stacked && series.length > 1 ? stack(series) : null;
  const tops: readonly (readonly Value[])[] = stacked ? stacked.tops : series;

  const dataExtent = extent(tops, times, input.start, input.end);
  if (!dataExtent) return null;
  const fit = input.yFit ?? false;
  const min = input.yMin ?? (fit ? dataExtent[0] : Math.min(0, dataExtent[0]));
  const max = input.yMax ?? Math.max(dataExtent[1], min);
  const ticks = niceTicks(min, max, {
    maxIntervals: input.maxYIntervals,
    binary: input.binary,
    fit,
  });
  const yDomain: [number, number] = [
    input.yMin ?? ticks.values[0] ?? 0,
    input.yMax ?? ticks.values.at(-1) ?? 1,
  ];
  const y: LinearScale = { domain: yDomain, range: [plot.bottom, plot.top] };

  const { start, end } = input;
  // Bars are centred on their time, so leave half a bar of room at each end.
  const pad = kind === 'bar' ? expectedInterval / 2 : 0;
  const x: LinearScale = { domain: [start - pad, end + pad], range: [plot.left, plot.right] };

  const maxPoints = Math.max(2, Math.floor((plot.right - plot.left) / 2));
  const lines: Point[][][] = [];
  const areas: { top: Point[]; base: Point[] }[][] = [];
  const pointY: number[][] = [];
  const barRects: Bar[][] = [];
  const areaBase = Math.max(yDomain[0], Math.min(0, yDomain[1]));

  tops.forEach((values, s) => {
    pointY.push(values.map((v) => (v === null || !Number.isFinite(v) ? NaN : scale(y, v))));
    if (kind === 'bar') {
      const base = stacked?.bases[s];
      const rects = bars(times, values, x, y, expectedInterval);
      if (base) {
        // A stacked bar starts where the series below it ends.
        let r = 0;
        values.forEach((v, i) => {
          if (v === null || !Number.isFinite(v)) return;
          const rect = rects[r++]!;
          rect.height = Math.max(0, scale(y, base[i]!) - rect.y);
        });
      }
      barRects.push(rects);
      return;
    }
    const runs = findRuns(times, values, expectedInterval);
    const kept = downsample(times, values, runs, maxPoints);
    const runLines = runPoints(times, values, runs, kept, x, y);
    lines.push(runLines);
    if (input.area || stacked) {
      const base = stacked?.bases[s] ?? times.map(() => areaBase);
      areas.push(
        runs.map((run, r) => ({
          top: runLines[r]!,
          base: basePoints(times, base, run, kept, x, y),
        })),
      );
    }
  });

  return {
    x,
    y,
    xTicks: timeTicks(start, end, input.maxXTicks),
    yTicks: ticks.values.filter((v) => v >= yDomain[0] && v <= yDomain[1]),
    yStep: ticks.step,
    lines,
    areas,
    bars: barRects,
    pointX: times.map((t) => scale(x, t)),
    pointY,
  };
}
