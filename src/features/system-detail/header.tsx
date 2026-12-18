import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { formatDuration } from '@/components/format';
import { Icon } from '@/components/icon';
import type { System } from '@/hub';
import { space, touchTarget, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { strings } from './strings';

export function statusText(system: System): string {
  switch (system.status) {
    case 'up':
      return strings.status.up(
        system.uptimeSeconds === null ? null : formatDuration(system.uptimeSeconds),
      );
    case 'down':
      return strings.status.down;
    case 'paused':
      return strings.status.paused;
    case 'pending':
      return strings.status.pending;
  }
}

const statusColor: Record<System['status'], keyof Palette> = {
  up: 'textMuted',
  down: 'down',
  paused: 'textMuted',
  pending: 'textMuted',
};

export interface HeaderProps {
  name: string;
  system: System | undefined;
  onBack: () => void;
  /** Shown only when the user may pause; null hides the button. */
  onTogglePause: (() => void) | null;
  busy: boolean;
}

function RoundButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: 'back' | 'pause' | 'play';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.round,
        { backgroundColor: palette.card },
        (pressed || disabled) && styles.dim,
      ]}>
      <Icon name={icon} color={palette.text} size={22} />
    </Pressable>
  );
}

/** Back, the system's name and status words, and pause or resume. */
export function Header({ name, system, onBack, onTogglePause, busy }: HeaderProps) {
  const paused = system?.status === 'paused';
  return (
    <View style={styles.row}>
      <RoundButton icon="back" label={strings.back} onPress={onBack} />
      <View style={styles.title}>
        <AppText variant="title" accessibilityRole="header" numberOfLines={2}>
          {name}
        </AppText>
        {system && (
          <AppText variant="caption" color={statusColor[system.status]}>
            {statusText(system)}
          </AppText>
        )}
      </View>
      {system && onTogglePause && (
        <RoundButton
          icon={paused ? 'play' : 'pause'}
          label={paused ? strings.pause.resumeLabel(name) : strings.pause.pauseLabel(name)}
          onPress={onTogglePause}
          disabled={busy}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1, gap: 2 },
  round: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.6 },
});
