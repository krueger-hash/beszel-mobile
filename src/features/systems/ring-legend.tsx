import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { ringMetrics } from '@/components/rings/ring-geometry';
import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { text } from './text';

/** "● CPU ● Memory ● Disk", in ring order and colours. */
export function RingLegend() {
  const palette = usePalette();
  return (
    <View style={styles.row} accessible accessibilityLabel={text.legendLabel}>
      {ringMetrics.map((metric) => (
        <View key={metric} style={styles.item}>
          <View style={[styles.dot, { backgroundColor: palette[metric] }]} />
          <AppText variant="caption" color="textMuted">
            {text.legend[metric]}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
