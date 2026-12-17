import type { Value } from './series';

/** Series shown by name in the scrub readout before the rest collapse into "and N more". */
export const maxReadoutSeries = 5;

export interface ReadoutLine {
  text: string;
  /** Index of the series whose colour the line takes, or -1 for neutral text. */
  series: number;
}

/**
 * The scrub readout for one record: the time, then each series' value. With more series than
 * fit, the largest values are named and the rest counted, so the box stays a fixed height.
 */
export function readoutLines(
  timeText: string,
  series: readonly { label: string; values: readonly Value[] }[],
  index: number,
  formatValue: (value: number) => string,
  max = maxReadoutSeries,
): ReadoutLine[] {
  const named = series.length > 1;
  const entries = series.map((s, i) => ({ s, i, value: s.values[index] ?? null }));
  const shown =
    entries.length > max
      ? entries
          .filter((e) => e.value !== null)
          .sort((a, b) => (b.value as number) - (a.value as number))
          .slice(0, max)
      : entries;
  const lines: ReadoutLine[] = [{ text: timeText, series: -1 }];
  for (const { s, i, value } of shown) {
    const text = value === null || !Number.isFinite(value) ? '–' : formatValue(value);
    lines.push({ text: named ? `${s.label} ${text}` : text, series: i });
  }
  const hidden = entries.length - shown.length;
  if (entries.length > max && hidden > 0) lines.push({ text: `and ${hidden} more`, series: -1 });
  return lines.map((line) => ({ ...line, text: plainSpaces(line.text) }));
}

/** Skia draws a box for glyphs the font lacks, such as the narrow space before "PM". */
function plainSpaces(text: string): string {
  return text.replace(/\s/g, ' ');
}

/** How many lines the readout box needs for `count` series, the same at every record. */
export function readoutSlots(count: number, max = maxReadoutSeries): number {
  return 1 + Math.min(count, max) + (count > max ? 1 : 0);
}
