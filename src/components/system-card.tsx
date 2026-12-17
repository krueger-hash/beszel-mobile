import { memo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { space } from '@/theme/tokens';

import { AppText } from './app-text';
import { Card } from './card';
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

const ringSize = 86;

function SystemCardBase(props: SystemSummaryProps) {
  const { id, name, status, statusText, stale = false, onPress } = props;
  const { fontScale } = useWindowDimensions();
  const tone = toneOf(props);
  const values = shownValues(props);
  // At large text sizes the values no longer fit beside the rings, so they move below.
  const stacked = fontScale >= 1.4;
  return (
    <Card
      tone={tone}
      onPress={onPress ? () => onPress(id) : undefined}
      accessibilityLabel={describeSystem(props)}
      style={styles.card}>
      <View style={[styles.top, stacked && styles.topStacked]}>
        <Rings
          size={ringSize}
          values={values}
          identity={id}
          decorative
          style={status === 'paused' || stale ? styles.dimmed : undefined}
        />
        {values && (
          <View style={[styles.values, stacked && styles.valuesStacked]}>
            {ringMetrics.map((metric) => (
              <MetricValue
                key={metric}
                metric={metric}
                value={values[metric]}
                offending={isOffending(props, metric)}
                stale={stale}
              />
            ))}
          </View>
        )}
      </View>
      <AppText variant="headline" numberOfLines={1} style={styles.name}>
        {name}
      </AppText>
      <AppText variant="caption" color={statusColor[tone]} numberOfLines={2}>
        {statusText}
      </AppText>
    </Card>
  );
}

/** A system as a ring card, two per row. Memoised by content for live-updating lists. */
export const SystemCard = memo(SystemCardBase, sameSummary);

const styles = StyleSheet.create({
  card: { flex: 1, minHeight: 176 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  topStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.sm },
  values: { gap: 3, alignItems: 'flex-end' },
  valuesStacked: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  name: { marginTop: space.lg },
  dimmed: { opacity: 0.5 },
});
