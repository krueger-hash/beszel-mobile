import {
  checkQuietHoursInput,
  fromLocal,
  quietHoursSchedule,
  toLocal,
  toQuietHoursInput,
  toQuietHoursRecord,
  type TimeZone,
} from './quiet-hours';
import type { QuietHours } from './types';

/** A real IANA time zone, from the test runner's time zone data. */
function zone(name: string): TimeZone {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: name,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  return {
    offsetMinutes(utcMs) {
      const parts = Object.fromEntries(format.formatToParts(utcMs).map((p) => [p.type, p.value]));
      const wall = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute),
      );
      return Math.round((wall - Math.floor(utcMs / 60_000) * 60_000) / 60_000);
    },
  };
}

const berlin = zone('Europe/Berlin');
const newYork = zone('America/New_York');
const kolkata = zone('Asia/Kolkata');
const auckland = zone('Pacific/Auckland');

const daily = (start: string, end: string): QuietHours => ({
  id: 'q',
  systemId: null,
  repeat: 'daily',
  start: Date.parse(start),
  end: Date.parse(end),
});

const clock = (s: { hour: number; minute: number }) =>
  `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}`;

const WINTER = Date.UTC(2026, 11, 17, 12, 0); // 17 Dec 2026
const SUMMER = Date.UTC(2026, 6, 1, 12, 0); // 1 Jul 2026

describe('daily windows', () => {
  it('store the local time of day in UTC, as the web dashboard does', () => {
    const input = {
      repeat: 'daily' as const,
      systemId: null,
      start: { hour: 23, minute: 0 },
      end: { hour: 7, minute: 0 },
    };
    expect(toQuietHoursRecord(input, WINTER, berlin)).toEqual({
      type: 'daily',
      start: '2026-12-17T22:00:00.000Z',
      end: '2026-12-17T06:00:00.000Z',
    });
    expect(toQuietHoursRecord(input, SUMMER, berlin)).toMatchObject({
      start: '2026-07-01T21:00:00.000Z',
      end: '2026-07-01T05:00:00.000Z',
    });
    expect(toQuietHoursRecord(input, WINTER, newYork)).toMatchObject({
      start: '2026-12-18T04:00:00.000Z',
      end: '2026-12-17T12:00:00.000Z',
    });
    expect(
      toQuietHoursRecord(
        { ...input, start: { hour: 9, minute: 15 }, end: { hour: 17, minute: 45 } },
        WINTER,
        kolkata,
      ),
    ).toMatchObject({ start: '2026-12-17T03:45:00.000Z', end: '2026-12-17T12:15:00.000Z' });
  });

  it('show in local time, cross midnight, and are active exactly when the hub is quiet', () => {
    const window = daily('2026-12-17T22:00:00Z', '2026-12-17T06:00:00Z');
    const at = (iso: string) => quietHoursSchedule(window, Date.parse(iso), berlin);

    const evening = at('2026-12-17T22:30:00Z');
    expect([clock(evening.start), clock(evening.end)]).toEqual(['23:00', '07:00']);
    expect(evening).toMatchObject({ crossesMidnight: true, activeNow: true, past: false });
    expect(at('2026-12-18T05:59:00Z').activeNow).toBe(true);
    expect(at('2026-12-18T06:00:00Z').activeNow).toBe(false);
    expect(at('2026-12-17T21:59:00Z').activeNow).toBe(false);
  });

  it('cross midnight in local time even when the UTC window does not', () => {
    // 22:00 to 02:00 in New York is 03:00 to 07:00 UTC in winter.
    const window = daily('2026-12-18T03:00:00Z', '2026-12-18T07:00:00Z');
    const schedule = quietHoursSchedule(window, Date.parse('2026-12-18T06:00:00Z'), newYork);
    expect([clock(schedule.start), clock(schedule.end)]).toEqual(['22:00', '02:00']);
    expect(schedule).toMatchObject({ crossesMidnight: true, activeNow: true });
  });

  it('show when the hub really is quiet after a daylight saving change', () => {
    // Saved in December in Berlin as 23:00 to 07:00. The hub keeps the UTC clock times, so
    // in summer it is quiet from 00:00 to 08:00 local time, and the app says so.
    const window = daily('2026-12-17T22:00:00Z', '2026-12-17T06:00:00Z');
    const summer = quietHoursSchedule(window, Date.parse('2026-07-01T22:30:00Z'), berlin);
    expect([clock(summer.start), clock(summer.end)]).toEqual(['00:00', '08:00']);
    expect(summer).toMatchObject({ crossesMidnight: false, activeNow: true });
    // Southern hemisphere: Auckland is +13 in December and +12 in July.
    const nz = daily('2026-12-17T09:00:00Z', '2026-12-17T18:00:00Z');
    expect(clock(quietHoursSchedule(nz, WINTER, auckland).start)).toBe('22:00');
    expect(clock(quietHoursSchedule(nz, SUMMER, auckland).start)).toBe('21:00');
  });

  it('show what was typed on the day the clocks change', () => {
    // 29 Mar 2026, after Berlin moved to +2 at 01:00 UTC. A window typed as 01:00 to 05:00 shows
    // with today's offset, so it must be stored with today's offset too.
    const now = Date.parse('2026-03-29T10:00:00Z');
    const input = {
      repeat: 'daily' as const,
      systemId: null,
      start: { hour: 1, minute: 0 },
      end: { hour: 5, minute: 0 },
    };
    const record = toQuietHoursRecord(input, now, berlin);
    expect(record).toMatchObject({
      start: '2026-03-28T23:00:00.000Z',
      end: '2026-03-29T03:00:00.000Z',
    });
    const schedule = quietHoursSchedule(daily(record.start, record.end), now, berlin);
    expect([clock(schedule.start), clock(schedule.end)]).toEqual(['01:00', '05:00']);
    // New York changes on 8 Mar 2026, before its morning.
    const nyNow = Date.parse('2026-03-08T04:00:00Z'); // 23:00 on the 7th, still -5
    const nyRecord = toQuietHoursRecord(input, nyNow, newYork);
    const nySchedule = quietHoursSchedule(daily(nyRecord.start, nyRecord.end), nyNow, newYork);
    expect([clock(nySchedule.start), clock(nySchedule.end)]).toEqual(['01:00', '05:00']);
  });

  it('read back into the same local times for editing', () => {
    for (const tz of [berlin, newYork, kolkata, auckland]) {
      for (const now of [WINTER, SUMMER]) {
        const input = {
          repeat: 'daily' as const,
          systemId: 'a',
          start: { hour: 22, minute: 30 },
          end: { hour: 6, minute: 15 },
        };
        const record = toQuietHoursRecord(input, now, tz);
        const window = daily(record.start, record.end);
        expect(toQuietHoursInput({ ...window, systemId: 'a' }, now, tz)).toEqual(input);
      }
    }
  });
});

describe('one-time windows', () => {
  it('store instants and read back across a daylight saving change', () => {
    // The night Berlin moves its clocks forward: 7 hours, not 8.
    const input = {
      repeat: 'once' as const,
      systemId: null,
      start: { year: 2026, month: 3, day: 28, hour: 22, minute: 0 },
      end: { year: 2026, month: 3, day: 29, hour: 6, minute: 0 },
    };
    const record = toQuietHoursRecord(input, WINTER, berlin);
    expect(record).toEqual({
      type: 'one-time',
      start: '2026-03-28T21:00:00.000Z',
      end: '2026-03-29T04:00:00.000Z',
    });
    const window: QuietHours = {
      id: 'q',
      systemId: null,
      repeat: 'once',
      start: Date.parse(record.start),
      end: Date.parse(record.end),
    };
    expect(toQuietHoursInput(window, WINTER, berlin)).toEqual(input);
    expect(quietHoursSchedule(window, Date.parse('2026-03-29T03:59:00Z'), berlin)).toMatchObject({
      activeNow: true,
      past: false,
    });
    expect(quietHoursSchedule(window, Date.parse('2026-03-29T04:00:00Z'), berlin)).toMatchObject({
      activeNow: false,
      past: true,
    });
  });

  it('keep the local time in New York and Kolkata', () => {
    const local = { year: 2026, month: 11, day: 1, hour: 1, minute: 30 };
    for (const tz of [newYork, kolkata, auckland]) {
      expect(toLocal(fromLocal(local, tz), tz)).toEqual(local);
    }
    // 1 Nov 2026 01:30 happens twice in New York; either instant is that wall time.
    expect([Date.parse('2026-11-01T05:30:00Z'), Date.parse('2026-11-01T06:30:00Z')]).toContain(
      fromLocal(local, newYork),
    );
  });

  it('land within an hour of a time a clock change skips', () => {
    const skipped = { year: 2026, month: 3, day: 29, hour: 2, minute: 30 };
    const instant = fromLocal(skipped, berlin);
    const wall = Date.UTC(2026, 2, 29, 2, 30);
    expect(Math.abs(instant + berlin.offsetMinutes(instant) * 60_000 - wall)).toBeLessThanOrEqual(
      3_600_000,
    );
  });
});

describe('checking an entered window', () => {
  it('refuses windows that are never quiet', () => {
    expect(
      checkQuietHoursInput(
        {
          repeat: 'daily',
          systemId: null,
          start: { hour: 8, minute: 0 },
          end: { hour: 8, minute: 0 },
        },
        WINTER,
      ),
    ).toBe('sameTimes');
    expect(
      checkQuietHoursInput(
        {
          repeat: 'once',
          systemId: null,
          start: { year: 2026, month: 12, day: 2, hour: 8, minute: 0 },
          end: { year: 2026, month: 12, day: 1, hour: 9, minute: 0 },
        },
        WINTER,
      ),
    ).toBe('endBeforeStart');
    expect(
      checkQuietHoursInput(
        {
          repeat: 'daily',
          systemId: null,
          start: { hour: 23, minute: 0 },
          end: { hour: 7, minute: 0 },
        },
        WINTER,
      ),
    ).toBeNull();
  });

  it('refuses a one-time window that has already ended', () => {
    const window = (endHour: number) => ({
      repeat: 'once' as const,
      systemId: null,
      start: { year: 2026, month: 12, day: 17, hour: 8, minute: 0 },
      end: { year: 2026, month: 12, day: 17, hour: endHour, minute: 0 },
    });
    // WINTER is 13:00 in Berlin.
    expect(checkQuietHoursInput(window(12), WINTER, berlin)).toBe('alreadyOver');
    expect(checkQuietHoursInput(window(13), WINTER, berlin)).toBe('alreadyOver');
    expect(checkQuietHoursInput(window(14), WINTER, berlin)).toBeNull();
    // A daily window never ends.
    expect(
      checkQuietHoursInput(
        {
          repeat: 'daily',
          systemId: null,
          start: { hour: 1, minute: 0 },
          end: { hour: 2, minute: 0 },
        },
        WINTER,
        berlin,
      ),
    ).toBeNull();
  });
});
