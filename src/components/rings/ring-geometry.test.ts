import { describeRings, minDash, ringArc, ringLayout } from './ring-geometry';

describe('ringArc', () => {
  const radius = 15;
  const stroke = 4;
  const circumference = 2 * Math.PI * radius;
  /** Where the tip of the arc points, from 12 o'clock: the dash plus its round end cap. */
  const tip = (percent: number) => ringArc(percent, radius, stroke).dash + stroke / 2;
  /** What stays open between the tip and the start cap, which reaches back past 12 o'clock. */
  const gap = (percent: number) => circumference - tip(percent) - stroke / 2;

  it('draws nothing at 0 %, so round caps do not suggest a value', () => {
    expect(ringArc(0, radius, stroke).visible).toBe(false);
    expect(ringArc(0.3, radius, stroke).visible).toBe(false);
  });

  it('still shows a small value, with a dash long enough to draw its caps', () => {
    const arc = ringArc(2, radius, stroke);
    expect(arc.visible).toBe(true);
    expect(arc.dash).toBeGreaterThanOrEqual(minDash);
  });

  it('points the tip of the arc at the value', () => {
    expect(tip(50)).toBeCloseTo(circumference / 2);
    expect(tip(25)).toBeCloseTo(circumference / 4);
  });

  it('leaves a gap at 91 % on a small ring', () => {
    expect(gap(91)).toBeGreaterThan(stroke);
  });

  it('keeps a gap below 100 % and closes at 100 %', () => {
    expect(gap(99.4)).toBeCloseTo(stroke / 2);
    expect(ringArc(100, radius, stroke).dash).toBeCloseTo(circumference);
    expect(ringArc(140, radius, stroke).dash).toBeCloseTo(circumference);
  });

  it('treats a missing value as empty', () => {
    expect(ringArc(Number.NaN, radius, stroke).visible).toBe(false);
  });
});

describe('ringLayout', () => {
  it('fits three rings with gaps inside the square', () => {
    const { strokeWidth, radii } = ringLayout(86);
    expect(radii[0] + strokeWidth / 2).toBeCloseTo(43);
    expect(radii[1]).toBeLessThan(radii[0] - strokeWidth);
    expect(radii[2] - strokeWidth / 2).toBeGreaterThan(0);
  });
});

describe('describeRings', () => {
  it('reads values outside in', () => {
    expect(describeRings({ cpu: 47.2, memory: 72, disk: 58 })).toBe(
      'CPU 47%, memory 72%, disk 58%',
    );
  });

  it('says when there is nothing to show', () => {
    expect(describeRings(null)).toBe('No current usage');
  });
});
