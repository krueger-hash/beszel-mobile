import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';

import { font, space, type Palette } from '@/theme/tokens';

import { AppText } from './app-text';
import { Card } from './card';

export interface MetricCardProps {
  /** The metric's name, such as "CPU". */
  title: string;
  /** Palette colour for the title. CPU, memory and disk use their ring colours. */
  titleColor?: keyof Palette;
  /** The current value as text, such as "47%" or "46 of 64 GB". Null while unknown. */
  value: string | null;
}

/** A metric's name and current value above its chart. */
export function MetricCard({
  title,
  titleColor = 'text',
  value,
  children,
}: PropsWithChildren<MetricCardProps>) {
  return (
    <Card>
      <View style={styles.header}>
        <AppText color={titleColor} style={styles.title} accessibilityRole="header">
          {title}
        </AppText>
        <AppText style={styles.value} accessibilityLabel={`${title} now ${value ?? 'unknown'}`}>
          {value ?? '–'}
        </AppText>
      </View>
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    columnGap: space.sm,
    marginBottom: space.md,
  },
  title: { fontFamily: font.semibold, fontSize: 15 },
  value: { fontFamily: font.semibold, fontSize: 20 },
});
