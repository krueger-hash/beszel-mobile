import { Pressable, StyleSheet } from 'react-native';

import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Spoken instead of the label when the label alone is ambiguous, such as "Remove". */
  accessibilityLabel?: string;
}

/** A pill-shaped text button for actions such as "Try again". */
export function Button({ label, onPress, disabled = false, accessibilityLabel }: ButtonProps) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: palette.raised },
        (pressed || disabled) && styles.dim,
      ]}>
      <AppText style={styles.label}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: touchTarget,
    minWidth: touchTarget,
    borderRadius: radius.control,
    paddingHorizontal: space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  label: { fontFamily: font.semibold },
  dim: { opacity: 0.6 },
});
