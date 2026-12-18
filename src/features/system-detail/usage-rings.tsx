import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { formatPercent } from '@/components/format';
import { ringMetrics } from '@/components/rings/ring-geometry';
import { Rings, type RingValues } from '@/components/rings/rings';
import type { System } from '@/hub';
import { font, space } from '@/theme/tokens';

import { strings } from './strings';

/** Large rings with their values beside them. Empty unless the system is up. */
export function UsageRings({ system }: { system: System }) {
  const values: RingValues | null =
    system.status === 'up'
      ? {
          cpu: system.usage.cpuPercent,
          memory: system.usage.memoryPercent,
          disk: system.usage.diskPercent,
        }
      : null;
  return (
    <View style={styles.row}>
      <Rings size={172} values={values} identity={system.id} />
      <View style={styles.values}>
        {ringMetrics.map((metric) => {
          const value = values?.[metric] ?? null;
          const text = value === null ? '–' : formatPercent(value);
          return (
            <View
              key={metric}
              accessible
              accessibilityLabel={`${strings.rings[metric]} ${text}`}
              style={styles.value}>
              <AppText color="textMuted">{strings.rings[metric]}</AppText>
              <AppText color={values ? metric : 'textMuted'} style={styles.number}>
                {text}
              </AppText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: space.xl,
    rowGap: space.lg,
  },
  values: { gap: space.sm, minWidth: 110 },
  value: { gap: 0 },
  number: { fontFamily: font.semibold, fontSize: 30 },
});
