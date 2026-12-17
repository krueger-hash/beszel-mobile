import { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

export interface ToggleProps {
  value: boolean;
  onChange: (value: boolean) => void;
  /** What the toggle switches, for screen readers, such as "Quiet hours". */
  accessibilityLabel: string;
  disabled?: boolean;
}

const width = 52;
const height = 32;
const knob = 26;
const travel = width - knob - 6;

/** An on and off switch in the app's style. */
export function Toggle({ value, onChange, accessibilityLabel, disabled = false }: ToggleProps) {
  const palette = usePalette();
  const position = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    position.set(withTiming(value ? 1 : 0, { duration: 180, reduceMotion: ReduceMotion.System }));
  }, [position, value]);
  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: 3 + position.get() * travel }],
  }));
  return (
    <Pressable
      onPress={() => onChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      hitSlop={(touchTarget - height) / 2}
      style={[
        styles.track,
        { backgroundColor: value ? palette.toggleOn : palette.raised },
        disabled && styles.disabled,
      ]}>
      <Animated.View style={[styles.knob, knobStyle]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width, height, borderRadius: height / 2, justifyContent: 'center' },
  knob: { width: knob, height: knob, borderRadius: knob / 2, backgroundColor: '#FFFFFF' },
  disabled: { opacity: 0.5 },
});
