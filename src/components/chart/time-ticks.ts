import { formatClock, formatDate } from '../format';
import type { TimeRange } from '../time-range';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Tick spacings a person reads easily, shortest first. */
const steps = [
  5 * SECOND,
  10 * SECOND,
  15 * SECOND,
  30 * SECOND,
  MINUTE,
  2 * MINUTE,
  5 * MINUTE,
  10 * MINUTE,
  15 * MINUTE,
  20 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  7 * DAY,
  14 * DAY,
];

function localMidnight(time: number): Date {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date;
}

function ticksFor(start: number, end: number, step: number): number[] {
  const ticks: number[] = [];
  if (step < DAY) {
    // Count from local midnight so hour ticks land on round local hours in any time zone.
    const origin = localMidnight(start).getTime();
    for (let tick = origin + Math.ceil((start - origin) / step) * step; tick <= end; tick += step) {
      ticks.push(tick);
    }
    return ticks;
  }
  const days = Math.round(step / DAY);
  const date = localMidnight(start);
  if (date.getTime() < start) date.setDate(date.getDate() + 1);
  for (; date.getTime() <= end; date.setDate(date.getDate() + days)) ticks.push(date.getTime());
  return ticks;
}

/**
 * Times for x axis labels between `start` and `end`, at most `maxTicks` of them, on round local
 * times: whole minutes, hours or local midnights, depending on the span.
 */
export function timeTicks(start: number, end: number, maxTicks: number): number[] {
  if (!(end > start) || maxTicks < 1) return [];
  for (const step of steps) {
    if ((end - start) / step > maxTicks + 1) continue;
    const ticks = ticksFor(start, end, step);
    if (ticks.length <= maxTicks) return ticks;
  }
  return ticksFor(start, end, steps[steps.length - 1]!).slice(0, maxTicks);
}

/** An x axis label in local time suiting the range: seconds for 1m, a date for 1w and 30d. */
export function formatTimeTick(time: number, range: TimeRange): string {
  switch (range) {
    case '1m':
      return formatClock(time, { seconds: true });
    case '1w':
    case '30d':
      return formatDate(time, time);
    default:
      return formatClock(time);
  }
}

/** The time in the scrub readout: as precise as the data in the range. */
export function formatScrubTime(time: number, range: TimeRange): string {
  switch (range) {
    case '1m':
      return formatClock(time, { seconds: true });
    case '1w':
    case '30d':
      return `${formatDate(time, time)}, ${formatClock(time)}`;
    default:
      return formatClock(time);
  }
}
