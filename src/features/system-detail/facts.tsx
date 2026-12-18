import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { formatDuration } from '@/components/format';
import type { System } from '@/hub';
import { font, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { strings } from './strings';

const f = strings.facts;

export function factRows(system: System): { label: string; value: string }[] {
  const os = system.osName ?? (system.os ? strings.osNames[system.os] : null);
  const cores = f.cores(system.cpuCores, system.cpuThreads);
  const cpu = [system.cpuModel, cores || null].filter(Boolean).join(', ');
  const rows: { label: string; value: string | null }[] = [
    { label: f.hostname, value: system.hostname },
    {
      label: f.address,
      value: system.host ? (system.port ? `${system.host}:${system.port}` : system.host) : null,
    },
    { label: f.os, value: os },
    { label: f.kernel, value: system.kernel },
    { label: f.cpu, value: cpu || null },
    { label: f.agent, value: system.agentVersion },
    {
      label: f.uptime,
      value:
        system.status === 'up' && system.uptimeSeconds !== null
          ? formatDuration(system.uptimeSeconds)
          : null,
    },
  ];
  return rows.filter((r): r is { label: string; value: string } => r.value !== null);
}

/** Static facts about the system: host, operating system, kernel, CPU and agent. */
export function Facts({ system }: { system: System }) {
  const palette = usePalette();
  const rows = factRows(system);
  if (rows.length === 0) return null;
  return (
    <Card>
      <AppText variant="headline" accessibilityRole="header" style={styles.title}>
        {f.title}
      </AppText>
      {rows.map((row, i) => (
        <View
          key={row.label}
          accessible
          style={[styles.row, i > 0 && { borderTopColor: palette.hairline, borderTopWidth: 1 }]}>
          <AppText color="textMuted" style={styles.label}>
            {row.label}
          </AppText>
          <AppText style={styles.value} selectable>
            {row.value}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: space.sm },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: space.md,
    paddingVertical: space.sm,
  },
  label: { flexShrink: 0 },
  value: { flexShrink: 1, textAlign: 'right', fontFamily: font.medium },
});
