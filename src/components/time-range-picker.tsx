import type { StyleProp, ViewStyle } from 'react-native';

import { SegmentedControl, type Segment } from './segmented-control';
import { timeRangeInfo, timeRanges, type TimeRange } from './time-range';

export interface TimeRangePickerProps {
  value: TimeRange;
  onChange: (range: TimeRange) => void;
  /** Ranges to offer. Defaults to all; older hubs lack 1m. */
  ranges?: readonly TimeRange[];
  style?: StyleProp<ViewStyle>;
}

/** Chooses the time range for every chart on a screen. */
export function TimeRangePicker({
  value,
  onChange,
  ranges = timeRanges,
  style,
}: TimeRangePickerProps) {
  const segments: Segment<TimeRange>[] = ranges.map((range) => ({
    value: range,
    label: range,
    accessibilityLabel: timeRangeInfo[range].spoken,
  }));
  return <SegmentedControl segments={segments} value={value} onChange={onChange} style={style} />;
}
