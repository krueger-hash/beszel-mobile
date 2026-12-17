import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { font, radius, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Spoken instead of the label, for abbreviations such as "1h". */
  accessibilityLabel?: string;
}

export interface SegmentedControlProps<T extends string> {
  segments: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}

/** A row of mutually exclusive choices on a pill-shaped track. */
export function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
  style,
}: SegmentedControlProps<T>) {
  const palette = usePalette();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { backgroundColor: palette.card }, style]}>
      {segments.map((segment) => {
        const selected = segment.value === value;
        return (
          <Pressable
            key={segment.value}
            accessibilityRole="tab"
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityState={{ selected }}
            onPress={() => {
              if (!selected) onChange(segment.value);
            }}
            style={[styles.segment, selected && { backgroundColor: palette.raised }]}>
            <AppText
              color={selected ? 'text' : 'textMuted'}
              style={styles.label}
              maxFontSizeMultiplier={1.6}
              numberOfLines={1}>
              {segment.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: radius.control, padding: 4 },
  segment: {
    flex: 1,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control - 4,
    paddingHorizontal: 4,
  },
  label: { fontFamily: font.semibold, fontSize: 14 },
});
