import { Pressable, StyleSheet, View } from 'react-native';

import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { formatRelativeTime } from './format';
import { Icon } from './icon';

export interface StaleBannerProps {
  /** When the saved data was last fresh, in ms since the epoch. */
  savedAt: number;
  /** Why the data is not live, such as "Can't reach this hub." */
  reason?: string;
  onRetry?: () => void;
  now?: number;
}

/** Says that the screen shows saved data, how old it is, and offers to try again. */
export function StaleBanner({
  savedAt,
  reason = "Can't reach this hub.",
  onRetry,
  now,
}: StaleBannerProps) {
  const palette = usePalette();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: palette.card, borderColor: palette.hairline }]}>
      <Icon name="cloudOff" color={palette.textMuted} size={20} />
      <View style={styles.text}>
        <AppText style={styles.title}>Saved data from {formatRelativeTime(savedAt, now)}</AppText>
        <AppText variant="caption" color="textMuted">
          {reason}
        </AppText>
      </View>
      {onRetry ? (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
          <AppText style={styles.title}>Retry</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: radius.card - 6,
    borderWidth: 1,
    paddingLeft: space.lg,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  text: { flex: 1, paddingVertical: space.xs },
  title: { fontFamily: font.semibold, fontSize: 14 },
  retry: {
    minWidth: touchTarget + space.lg,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
  },
  pressed: { opacity: 0.6 },
});
