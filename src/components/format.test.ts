import {
  formatBytes,
  formatBytesOf,
  formatDuration,
  formatEventTime,
  formatPercent,
  formatRate,
  formatRelativeTime,
  formatTemperature,
  setFormatLocale,
} from './format';

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

describe('formatPercent', () => {
  it('rounds to whole numbers for rings and cards', () => {
    expect(formatPercent(47.4)).toBe('47%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(99.6)).toBe('100%');
  });

  it('keeps table precision when asked', () => {
    expect(formatPercent(47.44, { precise: true })).toBe('47.4%');
    expect(formatPercent(3.456, { precise: true })).toBe('3.46%');
  });

  it('shows a dash for missing values', () => {
    expect(formatPercent(Number.NaN)).toBe('–');
  });
});

describe('formatBytes', () => {
  it('uses 1024 steps and switches unit before four digits', () => {
    expect(formatBytes(50)).toBe('50 B');
    expect(formatBytes(512)).toBe('0.5 KB');
    expect(formatBytes(46 * 1024 ** 3)).toBe('46 GB');
    expect(formatBytes(1000 * 1024 ** 2)).toBe('0.98 GB');
    expect(formatBytes(2.5 * 1024 ** 4)).toBe('2.5 TB');
  });

  it('shows used of total in the total unit', () => {
    expect(formatBytesOf(46 * 1024 ** 3, 64 * 1024 ** 3)).toBe('46 of 64 GB');
    expect(formatBytesOf(512 * 1024 ** 2, 2 * 1024 ** 3)).toBe('0.5 of 2 GB');
  });
});

describe('formatRate', () => {
  it('shows bytes per second', () => {
    expect(formatRate(38 * 1024 ** 2)).toBe('38 MB/s');
  });

  it('shows bits per second in steps of 1000', () => {
    expect(formatRate(38 * 1000 ** 2, 'bits')).toBe('304 Mbps');
    expect(formatRate(100, 'bits')).toBe('800 bps');
  });
});

describe('formatTemperature', () => {
  it('shows Celsius or Fahrenheit', () => {
    expect(formatTemperature(81)).toBe('81 °C');
    expect(formatTemperature(45.25)).toBe('45.3 °C');
    expect(formatTemperature(81, 'F')).toBe('178 °F');
  });
});

describe('formatDuration', () => {
  it('uses the largest unit that fits', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(12 * 60 + 30)).toBe('12 min');
    expect(formatDuration(2 * 3600 + 5 * 60)).toBe('2 h 5 min');
    expect(formatDuration(3 * 3600)).toBe('3 h');
    expect(formatDuration(86400)).toBe('1 day');
    expect(formatDuration(42 * 86400 + 500)).toBe('42 days');
  });
});

describe('times', () => {
  const now = new Date(2026, 2, 20, 10, 0).getTime();

  it('is relative while recent, then a date', () => {
    expect(formatRelativeTime(now - 20_000, now)).toBe('just now');
    expect(formatRelativeTime(now - 12 * 60_000, now)).toBe('12 min ago');
    expect(formatRelativeTime(now - 3 * 3600_000, now)).toBe('3 h ago');
    expect(formatRelativeTime(new Date(2026, 2, 12, 9, 0).getTime(), now)).toBe('12 Mar');
    expect(formatRelativeTime(new Date(2025, 2, 12, 9, 0).getTime(), now)).toBe('12 Mar 2025');
  });

  it('names event days the way lists do', () => {
    expect(formatEventTime(new Date(2026, 2, 20, 9, 48).getTime(), now)).toBe('09:48');
    expect(formatEventTime(new Date(2026, 2, 19, 23, 0).getTime(), now)).toBe('Yesterday');
    expect(formatEventTime(new Date(2026, 2, 17, 8, 0).getTime(), now)).toBe('Tuesday');
    expect(formatEventTime(new Date(2026, 2, 2, 8, 0).getTime(), now)).toBe('2 Mar');
  });
});
