/** The chart time ranges the hub keeps data for, matching the web dashboard. */
export const timeRanges = ['1m', '1h', '12h', '24h', '1w', '30d'] as const;
export type TimeRange = (typeof timeRanges)[number];

interface TimeRangeInfo {
  /** Length of the range in milliseconds. */
  span: number;
  /**
   * Longest expected time between two records. Beszel's hub stores 1m records for the 1h view,
   * 10m records for 12h and so on; a longer break than this is a gap in the data.
   */
  expectedInterval: number;
  /** Spoken name, such as "last hour". */
  spoken: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const timeRangeInfo: Record<TimeRange, TimeRangeInfo> = {
  '1m': { span: MINUTE, expectedInterval: 2_000, spoken: 'last minute' },
  '1h': { span: HOUR, expectedInterval: MINUTE, spoken: 'last hour' },
  '12h': { span: 12 * HOUR, expectedInterval: 10 * MINUTE, spoken: 'last 12 hours' },
  '24h': { span: DAY, expectedInterval: 20 * MINUTE, spoken: 'last 24 hours' },
  '1w': { span: 7 * DAY, expectedInterval: 120 * MINUTE, spoken: 'last week' },
  '30d': { span: 30 * DAY, expectedInterval: 480 * MINUTE, spoken: 'last 30 days' },
};
