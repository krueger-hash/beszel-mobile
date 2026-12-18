/**
 * Every kind of alert a 0.21.2 hub knows, with the limits, units and defaults its web dashboard
 * uses (`internal/site/src/lib/alerts.ts` and `components/alerts/alerts-sheet.tsx`).
 * Kind names are the hub's own alert names.
 */

export type AlertKind =
  | 'Status'
  | 'CPU'
  | 'CPUIOWait'
  | 'CPUSteal'
  | 'Memory'
  | 'Disk'
  | 'Bandwidth'
  | 'NetworkMonitorLoss'
  | 'NetworkMonitorCert'
  | 'GPU'
  | 'Temperature'
  | 'LoadAvg1'
  | 'LoadAvg5'
  | 'LoadAvg15'
  | 'Battery'
  | 'ContainerHealth'
  | 'SystemdFailed';

/** The unit a threshold is stored in. */
export type AlertUnit = 'percent' | 'celsius' | 'megabytesPerSecond' | 'days' | 'loadAverage';

/** A unit a person may enter a threshold in, such as GB/s for bandwidth. */
export interface ThresholdScale {
  /** `megabytesPerSecond` or `gigabytesPerSecond`; the stored value is `entered × factor`. */
  unit: AlertUnit | 'gigabytesPerSecond';
  factor: number;
  min: number;
  max: number;
  step: number;
}

export interface ThresholdSpec {
  unit: AlertUnit;
  /** Limits in the stored unit. */
  min: number;
  max: number;
  step: number;
  default: number;
  /** `above`: active while the value exceeds the threshold; `below` for battery. */
  direction: 'above' | 'below';
  /** Whole numbers only (certificate days). */
  whole: boolean;
  /** Units to enter it in, smallest first. Absent: only `unit`. */
  scales?: readonly ThresholdScale[];
}

export interface DurationSpec {
  /** Minutes. */
  min: number;
  max: number;
  default: number;
}

export interface AlertKindSpec {
  kind: AlertKind;
  /** Null: the alert has no threshold, such as Status. The hub stores 0. */
  threshold: ThresholdSpec | null;
  /** Null: the alert fires on the first observation. The hub stores 0. */
  duration: DurationSpec | null;
  /** Down, as opposed to a metric being too high or low. */
  meansDown: boolean;
}

const DURATION: DurationSpec = { min: 1, max: 60, default: 10 };

const percent = (overrides: Partial<ThresholdSpec> = {}): ThresholdSpec => ({
  unit: 'percent',
  min: 1,
  max: 99,
  step: 1,
  default: 80,
  direction: 'above',
  whole: false,
  ...overrides,
});

const loadAverage: ThresholdSpec = {
  unit: 'loadAverage',
  min: 0.1,
  max: 100,
  step: 0.1,
  default: 10,
  direction: 'above',
  whole: false,
};

const spec = (
  kind: AlertKind,
  threshold: ThresholdSpec | null,
  duration: DurationSpec | null = DURATION,
): AlertKindSpec => ({ kind, threshold, duration, meansDown: kind === 'Status' });

/** In the order the web dashboard lists them. */
export const ALERT_KINDS: readonly AlertKindSpec[] = [
  spec('Status', null),
  spec('CPU', percent()),
  spec('CPUIOWait', percent()),
  spec('CPUSteal', percent()),
  spec('Memory', percent()),
  spec('Disk', percent()),
  spec('Bandwidth', {
    unit: 'megabytesPerSecond',
    // The hub converts bandwidth with 1024 × 1024, so 1 GB/s is 1024 MB/s.
    min: 0.1,
    max: 5 * 1024,
    step: 1,
    default: 80,
    direction: 'above',
    whole: false,
    scales: [
      { unit: 'megabytesPerSecond', factor: 1, min: 0.1, max: 250, step: 0.1 },
      { unit: 'gigabytesPerSecond', factor: 1024, min: 0.1, max: 5, step: 0.1 },
    ],
  }),
  spec('NetworkMonitorLoss', percent({ min: 0, max: 99.9, step: 0.1, default: 5 }), null),
  spec(
    'NetworkMonitorCert',
    {
      unit: 'days',
      min: 1,
      max: 365,
      step: 1,
      default: 14,
      direction: 'below',
      whole: true,
    },
    null,
  ),
  spec('GPU', percent()),
  spec('Temperature', { ...percent(), unit: 'celsius' }),
  spec('LoadAvg1', loadAverage),
  spec('LoadAvg5', loadAverage),
  spec('LoadAvg15', loadAverage),
  spec('Battery', percent({ default: 20, direction: 'below' })),
  spec('ContainerHealth', null),
  spec('SystemdFailed', null, null),
];

const BY_KIND = new Map(ALERT_KINDS.map((s) => [s.kind as string, s]));

/** The spec of a kind, or null for a name this app does not know (a newer hub). */
export function alertKindSpec(kind: string): AlertKindSpec | null {
  return BY_KIND.get(kind) ?? null;
}

function roundTo(value: number, step: number): number {
  // toFixed first, so 0.25 / 0.1 (2.4999…) rounds to 3 steps, as it reads.
  return Number((Math.round(Number((value / step).toFixed(9))) * step).toFixed(6));
}

/**
 * The scale a stored threshold reads best in: the largest whose range and step fit it, as the
 * web dashboard picks it.
 */
export function scaleFor(threshold: ThresholdSpec, stored: number): ThresholdScale | null {
  const scales = threshold.scales;
  if (!scales) return null;
  for (let i = scales.length - 1; i > 0; i--) {
    const scale = scales[i]!;
    const value = stored / scale.factor;
    if (
      value >= scale.min &&
      value <= scale.max &&
      Math.abs(roundTo(value, scale.step) - value) < 1e-6
    ) {
      return scale;
    }
  }
  return scales[0]!;
}

export type ThresholdProblem = 'notANumber' | 'tooLow' | 'tooHigh' | 'notWhole';

/** Checks an entered threshold (in `scale` when given) and returns the value to store. */
export function checkThreshold(
  threshold: ThresholdSpec,
  entered: number,
  scale: ThresholdScale | null = null,
): { ok: true; value: number } | { ok: false; problem: ThresholdProblem } {
  if (!Number.isFinite(entered)) return { ok: false, problem: 'notANumber' };
  // Snap to the scale's step, as the web dashboard does, so the stored value reopens in the
  // same scale (0.25 GB/s would store 256 MB/s, above the MB/s scale's limit).
  if (scale) entered = roundTo(entered, scale.step);
  const min = scale?.min ?? threshold.min;
  const max = scale?.max ?? threshold.max;
  if (entered < min) return { ok: false, problem: 'tooLow' };
  if (entered > max) return { ok: false, problem: 'tooHigh' };
  if (threshold.whole && entered !== Math.trunc(entered)) return { ok: false, problem: 'notWhole' };
  return { ok: true, value: Number((entered * (scale?.factor ?? 1)).toFixed(6)) };
}

export function checkDuration(
  duration: DurationSpec,
  minutes: number,
): { ok: true; value: number } | { ok: false; problem: ThresholdProblem } {
  if (!Number.isFinite(minutes)) return { ok: false, problem: 'notANumber' };
  if (minutes !== Math.trunc(minutes)) return { ok: false, problem: 'notWhole' };
  if (minutes < duration.min) return { ok: false, problem: 'tooLow' };
  if (minutes > duration.max) return { ok: false, problem: 'tooHigh' };
  return { ok: true, value: minutes };
}
