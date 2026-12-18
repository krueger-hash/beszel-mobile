import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { radius, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import type { SystemsLayout } from './preferences';
import { text } from './text';

const paths: Record<SystemsLayout, string> = {
  cards: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M4 6h16M4 12h16M4 18h16',
};

const options: { value: SystemsLayout; label: string }[] = [
  { value: 'cards', label: text.layoutCards },
  { value: 'list', label: text.layoutList },
];

/** Two icon buttons that choose between ring cards and the compact list. */
export function LayoutToggle({
  value,
  onChange,
}: {
  value: SystemsLayout;
  onChange: (layout: SystemsLayout) => void;
}) {
  const palette = usePalette();
  return (
    <View style={[styles.track, { backgroundColor: palette.card }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            style={[styles.button, selected && { backgroundColor: palette.raised }]}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path
                d={paths[option.value]}
                stroke={selected ? palette.text : palette.textMuted}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: radius.control, padding: 2 },
  button: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.control - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
