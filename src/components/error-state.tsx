import { StyleSheet, View } from 'react-native';

import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Button } from './button';
import { Icon } from './icon';

export interface ErrorStateProps {
  /** What happened, such as "Can't reach this hub". */
  title: string;
  /** What to do, such as "Check the address or your connection." */
  message?: string;
  onRetry?: () => void;
}

/** Shown in place of content that failed to load, with a way to try again. */
export function ErrorState({ title, message, onRetry }: ErrorStateProps) {
  const palette = usePalette();
  return (
    <View style={styles.box} accessibilityRole="alert">
      <Icon name="warning" color={palette.down} size={32} />
      <AppText variant="headline" style={styles.center}>
        {title}
      </AppText>
      {message ? (
        <AppText color="textMuted" style={styles.center}>
          {message}
        </AppText>
      ) : null}
      {onRetry ? <Button label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
  },
  center: { textAlign: 'center' },
});
