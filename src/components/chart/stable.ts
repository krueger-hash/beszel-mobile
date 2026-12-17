import { useState } from 'react';

import type { Value } from './series';

/**
 * Returns the previous value while `same` says nothing changed, so memoised chart work keyed on
 * it survives a parent re-render that passes new but equal arrays or functions.
 */
export function useStable<T>(value: T, same: (a: T, b: T) => boolean): T {
  const [kept, setKept] = useState(value);
  const unchanged = kept === value || same(kept, value);
  if (!unchanged) setKept(value);
  return unchanged ? kept : value;
}

export function sameNumbers(a: readonly Value[], b: readonly Value[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

interface SeriesLike {
  label: string;
  color: string;
  values: readonly Value[];
}

/** Same labels, colours and values, whatever the array identities. */
export function sameSeries(a: readonly SeriesLike[], b: readonly SeriesLike[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((s, i) => {
    const t = b[i]!;
    return s.label === t.label && s.color === t.color && sameNumbers(s.values, t.values);
  });
}

/** Values a formatter is tried on to tell whether a new function formats differently. */
const probes = [0, 0.123, 1, 47.5, 1234.5678, 1024 ** 2 * 3.3, 1024 ** 3 * 46];

/**
 * Keeps a formatter's identity while it formats the probe values the same way. Inline arrow
 * functions then no longer rebuild every readout, but a switch from °C to °F still does.
 */
export function useStableFormatter<A extends unknown[]>(
  format: (value: number, ...rest: A) => string,
  ...rest: A
): (value: number, ...rest: A) => string {
  const key = probes.map((p) => format(p, ...rest)).join('|');
  const [kept, setKept] = useState({ format, key });
  if (kept.key !== key) setKept({ format, key });
  return kept.key === key ? kept.format : format;
}
