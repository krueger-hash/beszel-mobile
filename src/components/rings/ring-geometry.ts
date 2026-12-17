/** The three ring metrics, outside in. */
export const ringMetrics = ['cpu', 'memory', 'disk'] as const;
export type RingMetric = (typeof ringMetrics)[number];

export const ringMetricLabels: Record<RingMetric, string> = {
  cpu: 'CPU',
  memory: 'Memory',
  disk: 'Disk',
};

export interface RingLayout {
  strokeWidth: number;
  /** Centre line radius of each ring, outside in. */
  radii: readonly [number, number, number];
}

/** Ring thickness and spacing for a square of `size` dp, matching the approved design. */
export function ringLayout(size: number): RingLayout {
  const strokeWidth = size * 0.12;
  const gap = Math.max(1, size * 0.022);
  const outer = size / 2 - strokeWidth / 2;
  return {
    strokeWidth,
    radii: [outer, outer - strokeWidth - gap, outer - 2 * (strokeWidth + gap)],
  };
}

/**
 * Shortest dash drawn, so a small value shows as a dot of one stroke width. Declared before
 * ringArc because the worklet captures it when the function is created.
 */
export const minDash = 0.1;

export interface RingArc {
  /** Length of the dash to draw, measured along the centre line and excluding the round caps. */
  dash: number;
  /** False when nothing should be drawn, because even a dot would overstate the value. */
  visible: boolean;
}

/**
 * Where a ring's arc ends for `percent`. As in the approved design, the start cap is centred on
 * 12 o'clock. The end cap adds half a stroke, so the dash stops that much early and the tip of the
 * arc points at the value. Values under half a percent draw nothing, and any value short of 100 %
 * keeps a gap of at least half a stroke, so a nearly full ring never looks closed.
 */
export function ringArc(percent: number, radius: number, strokeWidth: number): RingArc {
  'worklet';
  const circumference = 2 * Math.PI * radius;
  const p = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  if (p < 0.5) return { dash: 0, visible: false };
  if (p >= 100) return { dash: circumference, visible: true };
  const dash = Math.min(
    (p / 100) * circumference - strokeWidth / 2,
    circumference - 1.5 * strokeWidth,
  );
  // A zero-length dash may draw no round cap at all on Android, so a tiny value keeps a sliver.
  return { dash: Math.max(minDash, dash), visible: true };
}

const fullNames: Record<RingMetric, string> = { cpu: 'CPU', memory: 'memory', disk: 'disk' };

/** What a screen reader says for a set of rings. */
export function describeRings(values: Record<RingMetric, number | null> | null): string {
  if (!values) return 'No current usage';
  return ringMetrics
    .map((metric) => {
      const value = values[metric];
      return `${fullNames[metric]} ${value === null ? 'unknown' : `${Math.round(value)}%`}`;
    })
    .join(', ');
}
