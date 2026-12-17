import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

/** How a card marks trouble. Down outranks needs attention. */
export type CardTone = 'normal' | 'down' | 'attention';

export interface CardProps {
  tone?: CardTone;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/** A rounded surface on the screen background, outlined red or amber when something is wrong. */
export function Card({
  tone = 'normal',
  onPress,
  accessibilityLabel,
  accessibilityHint,
  style,
  children,
}: PropsWithChildren<CardProps>) {
  const palette = usePalette();
  const outline =
    tone === 'down'
      ? palette.downOutline
      : tone === 'attention'
        ? palette.attentionOutline
        : 'transparent';
  const cardStyle = [
    styles.card,
    { backgroundColor: palette.card, borderColor: outline },
    style,
  ] satisfies StyleProp<ViewStyle>;
  if (!onPress) {
    return (
      <View
        style={cardStyle}
        accessible={accessibilityLabel !== undefined}
        accessibilityLabel={accessibilityLabel}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [cardStyle, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1.5, padding: space.lg },
  pressed: { opacity: 0.75 },
});
