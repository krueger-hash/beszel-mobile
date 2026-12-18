/** The chosen time range, remembered across visits and app starts. */
import { useCallback, useState } from 'react';
import { createMMKV } from 'react-native-mmkv';

import { timeRanges, type TimeRange } from '@/components/time-range';

const storage = createMMKV({ id: 'preferences' });
const KEY = 'systemDetail.range.v1';
export const DEFAULT_RANGE: TimeRange = '1h';

export function readRange(): TimeRange {
  const value = storage.getString(KEY);
  return timeRanges.find((r) => r === value) ?? DEFAULT_RANGE;
}

export function writeRange(range: TimeRange): void {
  storage.set(KEY, range);
}

export function useRangePreference(): [TimeRange, (range: TimeRange) => void] {
  const [range, setRange] = useState(readRange);
  const choose = useCallback((next: TimeRange) => {
    setRange(next);
    writeRange(next);
  }, []);
  return [range, choose];
}
