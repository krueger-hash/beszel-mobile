import { StyleSheet, View } from 'react-native';

import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Button } from './button';
import { Icon, type IconName } from './icon';

export interface EmptyStateProps {
  title: string;
  message?: string;
  icon?: IconName;
  action?: { label: string; onPress: () => void };
}

/** Shown in place of a list or chart that has nothing to show yet. */
export function EmptyState({ title, message, icon = 'systems', action }: EmptyStateProps) {
  const palette = usePalette();
  return (
    <View style={styles.box}>
      <Icon name={icon} color={palette.textMuted} size={32} />
      <AppText variant="headline" style={styles.center}>
        {title}
      </AppText>
      {message ? (
        <AppText color="textMuted" style={styles.center}>
          {message}
        </AppText>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} /> : null}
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
