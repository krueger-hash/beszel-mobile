import { timeRangeInfo, type TimeRange } from '../time-range';
import { extent, hasGaps, type Value } from './series';

export interface DescribedSeries {
  label: string;
  values: readonly Value[];
}

function lastPresent(values: readonly Value[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (value !== null && value !== undefined && Number.isFinite(value)) return value;
  }
  return null;
}

/**
 * What a screen reader says for a chart: the title and range, then each series' lowest, highest
 * and latest value, and whether data is missing for part of the range.
 */
export function describeChart({
  title,
  range,
  times,
  series,
  formatValue,
  span,
  expectedInterval = 0,
}: {
  title: string;
  range: TimeRange;
  times: readonly number[];
  series: readonly DescribedSeries[];
  formatValue: (value: number) => string;
  /** The time span shown; missing records at either end count as missing data. */
  span?: { start: number; end: number };
  /** Overrides the range's expected time between records when longer. */
  expectedInterval?: number;
}): string {
  const head = `${title}, ${timeRangeInfo[range].spoken}`;
  const known = series.filter((s) => extent([s.values]) !== null);
  if (known.length === 0) return `${head}. No data.`;
  const parts = known.map((s) => {
    const [min, max] = extent([s.values])!;
    const latest = lastPresent(s.values)!;
    const prefix = series.length > 1 ? `${s.label}: ` : '';
    return `${prefix}lowest ${formatValue(min)}, highest ${formatValue(max)}, latest ${formatValue(latest)}`;
  });
  const gaps = hasGaps(
    times,
    series.map((s) => s.values),
    Math.max(timeRangeInfo[range].expectedInterval, expectedInterval),
    span,
  )
    ? ' Some data is missing.'
    : '';
  return `${head}. ${parts.join('. ')}.${gaps}`;
}
