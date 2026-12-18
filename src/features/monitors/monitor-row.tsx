import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import type { NetworkMonitor, SystemStatus } from '@/hub';
import { radius, space, touchTarget, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import {
  certificateLevel,
  certificateWords,
  formatLoss,
  highLoss,
  monitorLabel,
  statusWords,
  targetLabel,
  toneOf,
  type CertificateLevel,
  type MonitorTone,
} from './model';
import { text } from './text';

export interface MonitorRowProps {
  monitor: NetworkMonitor;
  systemStatus: SystemStatus | undefined;
  /** Shown under the target in hub-wide lists; left out inside a system. */
  systemName?: string;
  /** The values are saved data, not live. */
  stale?: boolean;
  now: number;
  onPress: (id: string) => void;
}

export const toneColor: Record<MonitorTone, keyof Palette> = {
  down: 'down',
  critical: 'down',
  attention: 'attention',
  normal: 'textMuted',
  muted: 'textMuted',
};

/** Certificate colours, as the dashboard's red and yellow dots. */
export const certificateColor: Record<CertificateLevel, keyof Palette | null> = {
  critical: 'down',
  warning: 'attention',
  ok: null,
};

/** One network monitor: its target, kind, status in words, loss and certificate when notable. */
function MonitorRowBase({
  monitor,
  systemStatus,
  systemName,
  stale = false,
  now,
  onPress,
}: MonitorRowProps) {
  const palette = usePalette();
  const tone = toneOf(monitor, systemStatus, now);
  const checked = tone !== 'muted';
  const label = monitorLabel(monitor);
  const status = statusWords(monitor, systemStatus);
  const loss =
    monitor.loss1hPercent !== null && monitor.loss1hPercent > 0 && checked
      ? text.rowLoss(formatLoss(monitor.loss1hPercent))
      : null;
  const cert = monitor.certificate ? certificateWords(monitor.certificate.expiresAt, now) : null;
  const certTone = checked ? certificateColor[certificateLevel(monitor, now)] : null;
  const details = [
    text.kindShort[monitor.kind],
    monitor.name ? targetLabel(monitor) : null,
    systemName,
  ]
    .filter(Boolean)
    .join(' · ');
  const outline =
    tone === 'down' || tone === 'critical'
      ? palette.downOutline
      : tone === 'attention'
        ? palette.attentionOutline
        : null;

  const spoken = [label, text.kind[monitor.kind], status, loss, cert, systemName]
    .filter(Boolean)
    .join('. ');

  return (
    <Pressable
      onPress={() => onPress(monitor.id)}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={text.openHint}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: palette.card, borderColor: outline ?? 'transparent' },
        pressed && styles.pressed,
      ]}>
      <View style={styles.main}>
        <AppText variant="headline" numberOfLines={2} style={styles.name}>
          {label}
        </AppText>
        <AppText variant="caption" color="textMuted" numberOfLines={1}>
          {details}
        </AppText>
        <AppText variant="caption" color={stale ? 'textMuted' : toneColor[tone]}>
          {status}
        </AppText>
        {loss ? (
          <AppText
            variant="caption"
            color={!stale && highLoss(monitor) ? 'attention' : 'textMuted'}>
            {loss}
          </AppText>
        ) : null}
        {cert ? (
          <AppText variant="caption" color={(!stale && certTone) || 'textMuted'}>
            {`${text.certificate.title}: ${cert}`}
          </AppText>
        ) : null}
      </View>
      <Icon name="chevronRight" color={palette.textMuted} size={18} />
    </Pressable>
  );
}

/** Re-renders only when its own monitor, system status or props change. */
export const MonitorRow = memo(MonitorRowBase);

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + space.lg,
    borderRadius: radius.card - 4,
    borderWidth: 1.5,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  main: { flex: 1, gap: 2 },
  name: { fontSize: 16 },
  pressed: { opacity: 0.75 },
});
