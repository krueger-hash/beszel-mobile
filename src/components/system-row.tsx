import { memo } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { ringMetrics } from './rings/ring-geometry';
import { Rings } from './rings/rings';
import {
  describeSystem,
  isOffending,
  MetricValue,
  sameSummary,
  shownValues,
  statusColor,
  toneOf,
  type SystemSummaryProps,
} from './system-summary';

const ringSize = 36;

function SystemRowBase(props: SystemSummaryProps) {
  const { id, name, status, statusText, stale = false, onPress } = props;
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  const tone = toneOf(props);
  const values = shownValues(props);
  const outline =
    tone === 'down' ? palette.downOutline : tone === 'attention' ? palette.attentionOutline : null;
  const stacked = fontScale >= 1.4;
  return (
    <Pressable
      onPress={onPress ? () => onPress(id) : undefined}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={describeSystem(props)}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: palette.card, borderColor: outline ?? 'transparent' },
        stacked && styles.rowStacked,
        pressed && styles.pressed,
      ]}>
      <View style={styles.main}>
        <Rings
          size={ringSize}
          values={values}
          identity={id}
          decorative
          style={status === 'paused' || stale ? styles.dimmed : undefined}
        />
        <View style={styles.text}>
          <AppText variant="headline" numberOfLines={1} style={styles.name}>
            {name}
          </AppText>
          <AppText variant="caption" color={statusColor[tone]} numberOfLines={1}>
            {statusText}
          </AppText>
        </View>
      </View>
      {values && (
        <View style={[styles.values, stacked && styles.valuesStacked]}>
          {ringMetrics.map((metric) => (
            <MetricValue
              key={metric}
              compact
              metric={metric}
              value={values[metric]}
              offending={isOffending(props, metric)}
              stale={stale}
            />
          ))}
        </View>
      )}
    </Pressable>
  );
}

/** A system as a compact row with small rings, about ten to a screen. Memoised by content. */
export const SystemRow = memo(SystemRowBase, sameSummary);

const styles = StyleSheet.create({
  row: {
    minHeight: Math.max(touchTarget, 60),
    borderRadius: radius.card - 6,
    borderWidth: 1.5,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1 },
  name: { fontSize: 16 },
  values: { flexDirection: 'row', gap: 2 },
  valuesStacked: { justifyContent: 'flex-start' },
  pressed: { opacity: 0.75 },
  dimmed: { opacity: 0.5 },
});
