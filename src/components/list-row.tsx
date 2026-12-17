import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Icon } from './icon';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Short text at the end, such as a time. */
  detail?: string;
  /** A control at the end, such as a Toggle. Replaces the chevron. */
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityHint?: string;
}

/** A rounded row for lists and settings: title, optional subtitle, and something at the end. */
export function ListRow({
  title,
  subtitle,
  detail,
  trailing,
  onPress,
  accessibilityHint,
}: ListRowProps) {
  const palette = usePalette();
  const content = (
    <>
      <View style={styles.text}>
        <AppText variant="headline" style={styles.title}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color="textMuted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {detail ? (
        <AppText variant="caption" color="textMuted">
          {detail}
        </AppText>
      ) : null}
      {trailing}
      {onPress && !trailing ? (
        <Icon name="chevronRight" color={palette.textMuted} size={18} />
      ) : null}
    </>
  );
  const rowStyle = [styles.row, { backgroundColor: palette.card }];
  if (!onPress) {
    return <View style={rowStyle}>{content}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [rowStyle, pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + space.lg,
    borderRadius: radius.card - 4,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16 },
  pressed: { opacity: 0.75 },
});
