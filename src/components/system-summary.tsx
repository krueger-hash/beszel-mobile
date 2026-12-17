import { StyleSheet, View } from 'react-native';

import { font } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import type { CardTone } from './card';
import { formatPercent } from './format';
import { describeRings, ringMetricLabels, type RingMetric } from './rings/ring-geometry';
import type { RingValues } from './rings/rings';

export type SystemStatus = 'up' | 'down' | 'paused' | 'pending';

/** What SystemCard and SystemRow show. Plain values, so list cells can skip unchanged rows. */
export interface SystemSummaryProps {
  id: string;
  name: string;
  status: SystemStatus;
  /** Words under the name: "Down for 12 min", "Disk above 90%", "14 containers". */
  statusText: string;
  /** Current usage. Ignored unless the system is up. */
  values: RingValues | null;
  /** The system is up and has at least one active alert. */
  needsAttention?: boolean;
  /** Ring values that caused an active alert; they get an amber fill. */
  offending?: readonly RingMetric[];
  /** The values are saved data from an earlier visit, not live. */
  stale?: boolean;
  onPress?: (id: string) => void;
}

export function toneOf({ status, needsAttention }: SystemSummaryProps): CardTone {
  if (status === 'down') return 'down';
  if (status === 'up' && needsAttention) return 'attention';
  return 'normal';
}

/** Values shown on the rings, or null when the rings should be empty. */
export function shownValues(props: SystemSummaryProps): RingValues | null {
  return props.status === 'up' ? props.values : null;
}

const statusWords: Record<SystemStatus, string> = {
  up: 'up',
  down: 'down',
  paused: 'paused',
  pending: 'waiting for first data',
};

/** One sentence for screen readers covering everything the card or row shows. */
export function describeSystem(props: SystemSummaryProps): string {
  const status =
    props.status === 'up' && props.needsAttention ? 'needs attention' : statusWords[props.status];
  const values = shownValues(props);
  return [
    props.name,
    status,
    props.statusText,
    values ? describeRings(values) : null,
    props.stale ? 'saved data, not live' : null,
  ]
    .filter(Boolean)
    .join(', ');
}

function sameValues(a: RingValues | null, b: RingValues | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.cpu === b.cpu && a.memory === b.memory && a.disk === b.disk;
}

function sameList(a: readonly RingMetric[] = [], b: readonly RingMetric[] = []): boolean {
  return a.length === b.length && a.every((metric, index) => metric === b[index]);
}

/** Props comparison for memo: compares values and offending metrics by content. */
export function sameSummary(a: SystemSummaryProps, b: SystemSummaryProps): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.status === b.status &&
    a.statusText === b.statusText &&
    a.needsAttention === b.needsAttention &&
    a.stale === b.stale &&
    a.onPress === b.onPress &&
    sameValues(a.values, b.values) &&
    sameList(a.offending, b.offending)
  );
}

export const statusColor = { down: 'down', attention: 'attention', normal: 'textMuted' } as const;

interface MetricValueProps {
  metric: RingMetric;
  value: number | null;
  offending: boolean;
  stale: boolean;
  compact?: boolean;
}

/** One ring value in its metric's colour, on an amber fill when it caused an alert. */
export function MetricValue({
  metric,
  value,
  offending,
  stale,
  compact = false,
}: MetricValueProps) {
  const palette = usePalette();
  const text = value === null ? '–' : formatPercent(value);
  return (
    <View
      style={[
        styles.value,
        compact && styles.valueCompact,
        offending && { backgroundColor: palette.attentionFill },
      ]}
      accessibilityLabel={`${ringMetricLabels[metric]} ${text}`}>
      <AppText
        style={[styles.valueText, compact && styles.valueTextCompact]}
        color={offending ? 'onAttentionFill' : stale ? 'textMuted' : metric}
        numberOfLines={1}>
        {text}
      </AppText>
    </View>
  );
}

export function isOffending(props: SystemSummaryProps, metric: RingMetric): boolean {
  return props.status === 'up' && (props.offending?.includes(metric) ?? false);
}

const styles = StyleSheet.create({
  value: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 1, alignSelf: 'flex-end' },
  valueCompact: { paddingHorizontal: 4, borderRadius: 5 },
  valueText: { fontFamily: font.semibold, fontSize: 15 },
  valueTextCompact: { fontSize: 14 },
});
