/**
 * Turns numbers from the hub into the short strings the app shows. Units follow the Beszel web
 * dashboard: bytes step by 1024 and switch unit before reaching four digits, bits step by 1000.
 */

let locale: string | undefined;
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Sets the locale for numbers and dates. Undefined means the phone's. Tests pin it. */
export function setFormatLocale(next: string | undefined) {
  locale = next;
  numberFormats.clear();
  dateFormats.clear();
}

/** A number with at most `digits` decimals and no trailing zeros, grouped for the locale. */
export function formatNumber(value: number, digits = 0): string {
  const key = String(digits);
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: digits });
    numberFormats.set(key, format);
  }
  // Avoids "-0" for tiny negative values.
  return format.format(value === 0 ? 0 : value);
}

/** Fewer decimals as values grow, so a value never needs more than three significant digits. */
function digitsFor(value: number): number {
  const abs = Math.abs(value);
  if (abs >= 100) return 0;
  if (abs >= 10) return 1;
  return 2;
}

/**
 * A percentage. Whole numbers by default, as on rings and cards; `precise` keeps Beszel's table
 * precision (one decimal from 10 %, two below).
 */
export function formatPercent(value: number, { precise = false } = {}): string {
  if (!Number.isFinite(value)) return '–';
  if (!precise) return `${formatNumber(Math.round(value))}%`;
  return `${formatNumber(value, value >= 10 ? 1 : 2)}%`;
}

interface Scaled {
  value: number;
  unit: string;
}

const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** Which power of 1024 to show bytes in. Beszel switches unit before a value reaches 1000. */
export function bytePower(bytes: number): number {
  if (bytes < 100) return 0;
  let power = 1;
  while (power < byteUnits.length - 1 && bytes >= 1000 * 1024 ** power) power++;
  return power;
}

function scaleBytes(bytes: number): Scaled {
  const power = bytePower(bytes);
  return { value: bytes / 1024 ** power, unit: byteUnits[power] ?? 'TB' };
}

function scaleBits(bits: number): Scaled {
  if (bits < 1000) return { value: bits, unit: 'b' };
  if (bits < 1000 ** 2) return { value: bits / 1000, unit: 'Kb' };
  if (bits < 1000 ** 3) return { value: bits / 1000 ** 2, unit: 'Mb' };
  if (bits < 1000 ** 4) return { value: bits / 1000 ** 3, unit: 'Gb' };
  return { value: bits / 1000 ** 4, unit: 'Tb' };
}

function joinScaled({ value, unit }: Scaled, suffix = ''): string {
  return `${formatNumber(value, digitsFor(value))} ${unit}${suffix}`;
}

/** An amount of data, such as "46 GB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return '–';
  return joinScaled(scaleBytes(Math.max(0, bytes)));
}

/** Used of total in the total's unit, such as "46 of 64 GB". */
export function formatBytesOf(used: number, total: number): string {
  if (!Number.isFinite(used) || !Number.isFinite(total)) return '–';
  const power = bytePower(Math.max(0, total));
  const usedValue = Math.max(0, used) / 1024 ** power;
  const totalValue = Math.max(0, total) / 1024 ** power;
  const usedText = formatNumber(usedValue, digitsFor(usedValue));
  return `${usedText} of ${formatNumber(totalValue, digitsFor(totalValue))} ${byteUnits[power]}`;
}

export type RateUnit = 'bytes' | 'bits';

/** A transfer rate, such as "38 MB/s" or, in bits, "304 Mbps". */
export function formatRate(bytesPerSecond: number, unit: RateUnit = 'bytes'): string {
  if (!Number.isFinite(bytesPerSecond)) return '–';
  const bytes = Math.max(0, bytesPerSecond);
  return unit === 'bits'
    ? joinScaled(scaleBits(bytes * 8), 'ps')
    : joinScaled(scaleBytes(bytes), '/s');
}

export type TemperatureUnit = 'C' | 'F';

/** A temperature from Celsius, such as "81 °C" or "178 °F". */
export function formatTemperature(celsius: number, unit: TemperatureUnit = 'C'): string {
  if (!Number.isFinite(celsius)) return '–';
  const value = unit === 'F' ? celsius * 1.8 + 32 : celsius;
  return `${formatNumber(value, Math.abs(value) >= 100 ? 0 : 1)} °${unit}`;
}

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

/** A length of time in words, such as "45 s", "12 min", "2 h 5 min" or "42 days". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '–';
  if (seconds < MINUTE) return `${Math.floor(seconds)} s`;
  if (seconds < HOUR) return `${Math.floor(seconds / MINUTE)} min`;
  if (seconds < DAY) {
    const hours = Math.floor(seconds / HOUR);
    const minutes = Math.floor((seconds % HOUR) / MINUTE);
    return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  const days = Math.floor(seconds / DAY);
  return days === 1 ? '1 day' : `${formatNumber(days)} days`;
}

function dateFormat(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }
  return format;
}

/** "12 Mar", or with the year when it is not the current one. */
export function formatDate(time: number, now = Date.now()): string {
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
  return sameYear
    ? dateFormat('day', { day: 'numeric', month: 'short' }).format(time)
    : dateFormat('dayYear', { day: 'numeric', month: 'short', year: 'numeric' }).format(time);
}

/** Hours and minutes in the phone's clock style, such as "09:48". */
export function formatClock(time: number, { seconds = false } = {}): string {
  return seconds
    ? dateFormat('clockSeconds', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(
        time,
      )
    : dateFormat('clock', { hour: '2-digit', minute: '2-digit' }).format(time);
}

/** How long ago, while recent ("12 min ago"); a date after a day. */
export function formatRelativeTime(time: number, now = Date.now()): string {
  const age = (now - time) / 1000;
  if (age < MINUTE) return 'just now';
  if (age < HOUR) return `${Math.floor(age / MINUTE)} min ago`;
  if (age < DAY) return `${Math.floor(age / HOUR)} h ago`;
  return formatDate(time, now);
}

function startOfDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** When something happened, as lists show it: "09:48" today, "Yesterday", "Tuesday", "12 Mar". */
export function formatEventTime(time: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / (DAY * 1000));
  if (days <= 0) return formatClock(time);
  if (days === 1) return 'Yesterday';
  if (days < 7) return dateFormat('weekday', { weekday: 'long' }).format(time);
  return formatDate(time, now);
}

/**
 * Decimals needed to tell ticks `step` apart: none for a step of 5, one for 2.5, two for 0.25.
 */
export function decimalsForStep(step: number): number {
  if (!(step > 0) || !Number.isFinite(step)) return 0;
  for (let decimals = 0; decimals < 6; decimals++) {
    const scaled = step * 10 ** decimals;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * scaled) return decimals;
  }
  return 6;
}

/** A percentage axis label with as many decimals as the tick step needs: "0.5%", "1%". */
export function formatPercentTick(value: number, step: number): string {
  return `${formatNumber(value, decimalsForStep(step))}%`;
}

function bytesTick(value: number, step: number, suffix: string): string {
  // The axis has up to four steps, so this is the unit of its top value: every tick shares it.
  let power = bytePower(Math.max(Math.abs(value), step * 4));
  while (power > 0 && decimalsForStep(step / 1024 ** power) > 3) power--;
  const scaled = value / 1024 ** power;
  return `${formatNumber(scaled, decimalsForStep(step / 1024 ** power))} ${byteUnits[power]}${suffix}`;
}

/** A byte axis label precise enough for the tick step, in one unit for the whole axis: "0.5 MB", "1 MB". */
export function formatBytesTick(value: number, step: number): string {
  return bytesTick(value, step, '');
}

/** A transfer rate axis label precise enough for the tick step: "512 KB/s". */
export function formatRateTick(value: number, step: number): string {
  return bytesTick(value, step, '/s');
}
