// Deterministic noise. The same seed, key and time always give the same value,
// so the seeded history and the live agent draw one continuous curve.

export const SEED = process.env.DEMO_SEED ?? "42";

/** FNV-1a 32 bit hash of a string. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Uniform value in [0, 1) for a key and an integer step. */
export function rand01(key: string, i = 0): number {
  let x = hash32(`${SEED}:${key}:${i}`);
  // final avalanche so neighbouring steps are unrelated
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Smooth value noise in [-1, 1] that changes over roughly `period` seconds. */
export function smooth(key: string, tSec: number, period: number): number {
  const x = tSec / period;
  const i = Math.floor(x);
  const f = x - i;
  const a = rand01(`${key}@${period}`, i) * 2 - 1;
  const b = rand01(`${key}@${period}`, i + 1) * 2 - 1;
  const w = (1 - Math.cos(f * Math.PI)) / 2;
  return a * (1 - w) + b * w;
}

/** Layered noise: slow drift, minute wobble and a little per-second jitter. */
export function drift(key: string, tSec: number): number {
  return (
    0.55 * smooth(key, tSec, 3 * 3600) +
    0.3 * smooth(key, tSec, 600) +
    0.12 * smooth(key, tSec, 45) +
    0.03 * smooth(key, tSec, 3)
  );
}

/** Daily load curve in [-1, 1], highest in the afternoon (UTC). */
export function diurnal(tSec: number, peakHourUtc = 15): number {
  const hour = (tSec / 3600) % 24;
  return Math.cos(((hour - peakHourUtc) / 24) * 2 * Math.PI);
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Short lowercase hex id derived from a key. */
export function hexId(key: string, length: number): string {
  let out = "";
  let i = 0;
  while (out.length < length) out += hash32(`${SEED}:${key}:${i++}`).toString(16).padStart(8, "0");
  return out.slice(0, length);
}
