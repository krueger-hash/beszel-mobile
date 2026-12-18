/**
 * Quiet hours between the phone's local time and the hub's UTC.
 *
 * The hub (`IsNotificationSilenced` in 0.21.2) compares UTC clock times for daily windows and
 * instants for one-time windows. Like the web dashboard, a daily window is saved as today's
 * date at the chosen local time, converted to UTC, so today's offset applies. Unlike the web
 * dashboard, which shows a daily window with the offset of the day it was saved, this shows it
 * with today's offset: after a daylight saving change the hub really silences an hour earlier
 * or later in local time, and the app says so.
 */
import type {
  LocalDateTime,
  LocalTime,
  QuietHours,
  QuietHoursInput,
  QuietHoursSchedule,
} from './types';

/** A time zone, as the offset from UTC in minutes at a moment (+60 for UTC+1). */
export interface TimeZone {
  offsetMinutes(utcMs: number): number;
}

/** The phone's time zone. */
export const deviceZone: TimeZone = {
  offsetMinutes: (utcMs) => -new Date(utcMs).getTimezoneOffset(),
};

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** Local wall time of an instant. */
export function toLocal(utcMs: number, zone: TimeZone = deviceZone): LocalDateTime {
  const shifted = new Date(utcMs + zone.offsetMinutes(utcMs) * MINUTE_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/**
 * The instant of a local wall time. A time that a daylight saving change skips lands an hour
 * away from it; a time that occurs twice picks one of the two.
 */
export function fromLocal(local: LocalDateTime, zone: TimeZone = deviceZone): number {
  const wall = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  // Two passes settle on the offset that applies at the result.
  const guess = wall - zone.offsetMinutes(wall) * MINUTE_MS;
  return wall - zone.offsetMinutes(guess) * MINUTE_MS;
}

const minutesOfDay = (t: LocalTime) => t.hour * 60 + t.minute;

function utcMinutesOfDay(utcMs: number): number {
  const date = new Date(utcMs);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

/** What the hub stores for an entered window: ISO strings in UTC. */
export function toQuietHoursRecord(
  input: QuietHoursInput,
  now: number,
  zone: TimeZone = deviceZone,
): { type: 'daily' | 'one-time'; start: string; end: string } {
  if (input.repeat === 'once') {
    return {
      type: 'one-time',
      start: new Date(fromLocal(input.start, zone)).toISOString(),
      end: new Date(fromLocal(input.end, zone)).toISOString(),
    };
  }
  // The offset of `now`, which is also the one quietHoursSchedule shows the window with, so a
  // window saved on the day the clocks change reads back as typed.
  const offset = zone.offsetMinutes(now);
  const today = toLocal(now, zone);
  const at = (time: LocalTime) =>
    new Date(
      Date.UTC(today.year, today.month - 1, today.day, time.hour, time.minute) - offset * MINUTE_MS,
    ).toISOString();
  return { type: 'daily', start: at(input.start), end: at(input.end) };
}

export type QuietHoursInputProblem = 'endBeforeStart' | 'sameTimes' | 'alreadyOver';

/** Whether the hub could ever be quiet in this window, from `now` on. */
export function checkQuietHoursInput(
  input: QuietHoursInput,
  now: number,
  zone: TimeZone = deviceZone,
): QuietHoursInputProblem | null {
  if (input.repeat === 'daily') {
    return minutesOfDay(input.start) === minutesOfDay(input.end) ? 'sameTimes' : null;
  }
  const order = (t: LocalDateTime) => Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute);
  if (order(input.end) <= order(input.start)) return 'endBeforeStart';
  return fromLocal(input.end, zone) <= now ? 'alreadyOver' : null;
}

/** A daily window is quiet at `now` exactly as the hub decides it. */
function dailyActive(window: QuietHours, now: number): boolean {
  const start = utcMinutesOfDay(window.start);
  const end = utcMinutesOfDay(window.end);
  const current = utcMinutesOfDay(now);
  return end < start ? current >= start || current < end : current >= start && current < end;
}

/** The window in local time now, and whether the hub is quiet in it right now. */
export function quietHoursSchedule(
  window: QuietHours,
  now: number,
  zone: TimeZone = deviceZone,
): QuietHoursSchedule {
  if (window.repeat === 'once') {
    return {
      repeat: 'once',
      start: toLocal(window.start, zone),
      end: toLocal(window.end, zone),
      crossesMidnight: false,
      activeNow: now >= window.start && now < window.end,
      past: now >= window.end,
    };
  }
  // Today's offset: the hub keeps the UTC clock time all year.
  const offset = zone.offsetMinutes(now);
  const wrap = (m: number) => (((m + offset) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const startMinutes = wrap(utcMinutesOfDay(window.start));
  const endMinutes = wrap(utcMinutesOfDay(window.end));
  const today = toLocal(now, zone);
  const clock = (m: number): LocalDateTime => ({
    ...today,
    hour: Math.floor(m / 60),
    minute: m % 60,
  });
  return {
    repeat: 'daily',
    start: clock(startMinutes),
    end: clock(endMinutes),
    crossesMidnight: endMinutes < startMinutes,
    activeNow: dailyActive(window, now),
    past: false,
  };
}

/** The entered form of a saved window, for editing: local times as shown now. */
export function toQuietHoursInput(
  window: QuietHours,
  now: number,
  zone: TimeZone = deviceZone,
): QuietHoursInput {
  const schedule = quietHoursSchedule(window, now, zone);
  if (window.repeat === 'once') {
    return { repeat: 'once', systemId: window.systemId, start: schedule.start, end: schedule.end };
  }
  const time = (t: LocalDateTime): LocalTime => ({ hour: t.hour, minute: t.minute });
  return {
    repeat: 'daily',
    systemId: window.systemId,
    start: time(schedule.start),
    end: time(schedule.end),
  };
}

/** A new window: once, from the next full hour for one hour. */
export function newQuietHoursInput(now: number, zone: TimeZone = deviceZone): QuietHoursInput {
  const hourMs = 60 * MINUTE_MS;
  const start = Math.ceil((now + 1) / hourMs) * hourMs;
  const localStart = toLocal(start, zone);
  return {
    repeat: 'once',
    systemId: null,
    start: { ...localStart, minute: 0 },
    end: { ...toLocal(start + hourMs, zone), minute: 0 },
  };
}

/** Adds days to a local date, keeping the time. */
export function addLocalDays(local: LocalDateTime, days: number): LocalDateTime {
  const date = new Date(Date.UTC(local.year, local.month - 1, local.day + days));
  return {
    ...local,
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}
