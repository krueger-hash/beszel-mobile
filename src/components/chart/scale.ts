import { bytePower } from '../format';

/** A linear map from a data domain to pixels. Plain numbers, so worklets can capture it. */
export interface LinearScale {
  domain: readonly [number, number];
  range: readonly [number, number];
}

export function scale(s: LinearScale, value: number): number {
  'worklet';
  const [d0, d1] = s.domain;
  const [r0, r1] = s.range;
  if (d1 === d0) return (r0 + r1) / 2;
  return r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);
}

export function invert(s: LinearScale, pixel: number): number {
  'worklet';
  const [d0, d1] = s.domain;
  const [r0, r1] = s.range;
  if (r1 === r0) return d0;
  return d0 + ((pixel - r0) / (r1 - r0)) * (d1 - d0);
}

export interface Ticks {
  /** Tick values, from the lowest up. The first is the domain minimum, the last its maximum. */
  values: number[];
  step: number;
}

const multipliers = [1, 2, 2.5, 5];

/**
 * The smallest "nice" step of at least `raw`. Decimal steps are 1, 2, 2.5 or 5 times a power of
 * ten, counted in `unit`. For bytes the unit is the KB, MB or GB the axis is labelled in, so it
 * reads "250 MB, 500 MB" rather than "238.4 MB, 476.8 MB".
 */
export function niceStepAtLeast(raw: number, unit = 1): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const scaled = raw / unit;
  const power = 10 ** Math.floor(Math.log10(scaled));
  for (const multiplier of multipliers) {
    const step = power * multiplier;
    if (step >= scaled * (1 - 1e-9)) return step * unit;
  }
  return power * 10 * unit;
}

export interface TickOptions {
  /** At most this many intervals between ticks. */
  maxIntervals?: number;
  /** Step in nice amounts of KB, MB, GB, for bytes. */
  binary?: boolean;
  /** Fit the data instead of starting at zero: a flat series gets a band around its value. */
  fit?: boolean;
}

/**
 * Ticks for a value axis covering `min` to `max`. The domain is widened to whole steps so the
 * top gridline sits at a round value. A flat series gets a domain from zero to its value, or with
 * `fit` a band around it. In binary mode an axis that would end at 1000 of a unit, which shows
 * as the next unit, steps in quarters of 1024 instead: "0.25 MB, 0.5 MB, 0.75 MB, 1 MB".
 */
export function niceTicks(min: number, max: number, options: TickOptions = {}): Ticks {
  const { maxIntervals = 4, binary = false, fit = false } = options;
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (hi === lo) {
    const pad = Math.max(1, Math.abs(hi) * 0.1);
    if (fit) {
      lo -= pad;
      hi += pad;
    } else if (hi === 0) hi = 1;
    else if (lo > 0) lo = 0;
    else hi = 0;
  }
  const unit = binary ? 1024 ** bytePower(Math.max(Math.abs(lo), Math.abs(hi))) : 1;
  let step = niceStepAtLeast((hi - lo) / maxIntervals, unit);
  let start = Math.floor(lo / step) * step;
  let end = Math.ceil(hi / step) * step;
  // Rounding both ends outwards can add an interval; take the next step up until it fits.
  while (Math.round((end - start) / step) > maxIntervals) {
    step = niceStepAtLeast(step * 1.001, unit);
    start = Math.floor(lo / step) * step;
    end = Math.ceil(hi / step) * step;
  }
  let count = Math.round((end - start) / step);
  if (binary && start === 0 && end / unit >= 1000) {
    // Halves and quarters of 1024 stay whole numbers of the smaller unit.
    count = 2 ** Math.floor(Math.log2(count));
    end = 1024 * unit;
    step = end / count;
  }
  const values = Array.from({ length: count + 1 }, (_, i) => roundTo(start + i * step, step));
  return { values, step };
}

/** Removes floating point noise such as 0.30000000000000004. */
function roundTo(value: number, step: number): number {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 2);
  return Number(value.toFixed(Math.min(decimals, 12)));
}
