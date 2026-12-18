import { memo, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SystemCard } from '@/components/system-card';
import { SystemRow } from '@/components/system-row';
import { hub, type System } from '@/hub';
import { space } from '@/theme/tokens';

import { downForText, statusText } from './status-text';

/**
 * Flat, rounded values of one system: the selector re-renders the cell only when one of
 * them changes, so a live update that moves CPU from 12.3 to 12.4 % costs nothing.
 */
function summarise(system: System | undefined) {
  if (!system) return null;
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  return {
    name: system.name,
    status: system.status,
    needsAttention: system.needsAttention,
    cpu: round(system.usage.cpuPercent),
    memory: round(system.usage.memoryPercent),
    disk: round(system.usage.diskPercent),
    // "Down for 12 min" changes with time, not with the store: the cell ticks it instead.
    downSince: system.status === 'down' ? system.lastSeenAt : null,
    statusText: system.status === 'down' && system.lastSeenAt !== null ? '' : statusText(system),
  };
}

const CLOCK_TICK_MS = 10_000;

/** The time now, updated every few seconds while `enabled`. */
function useClock(enabled: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, CLOCK_TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [enabled]);
  return now;
}

export interface SystemCellProps {
  id: string;
  compact: boolean;
  stale: boolean;
  onPress: (id: string) => void;
}

/** One system in the systems list. Reads its own system, so others changing leave it alone. */
export const SystemCell = memo(function SystemCell({
  id,
  compact,
  stale,
  onPress,
}: SystemCellProps) {
  const summary = hub.useSystem(id, summarise);
  const downSince = summary?.downSince ?? null;
  const now = useClock(downSince !== null);
  if (!summary) return null;
  const props = {
    id,
    name: summary.name,
    status: summary.status,
    statusText: downSince === null ? summary.statusText : downForText(downSince, now),
    needsAttention: summary.needsAttention,
    values: { cpu: summary.cpu, memory: summary.memory, disk: summary.disk },
    stale,
    onPress,
  };
  return (
    <View style={styles.cell}>
      {compact ? <SystemRow {...props} /> : <SystemCard {...props} />}
    </View>
  );
});

const styles = StyleSheet.create({ cell: { flex: 1, padding: space.xs } });
