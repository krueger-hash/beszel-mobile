import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { hub, monitors } from '@/hub';
import { space } from '@/theme/tokens';

import { sortMonitors } from './model';
import { MonitorRow } from './monitor-row';
import { openMonitor } from './open';
import { text } from './text';
import { useNow } from './use-now';

export interface SystemMonitorsProps {
  systemId: string;
  /** False while another screen covers this one: live updates stop. Default true. */
  active?: boolean;
}

/**
 * The network monitors of one system, problems first, for the system detail screen. Draws
 * nothing while the system has none, as on the web dashboard.
 */
export function SystemMonitors({ systemId, active = true }: SystemMonitorsProps) {
  monitors.useLive(active);
  const list = monitors.useForSystem(systemId);
  const status = monitors.useStatus();
  const systemStatus = hub.useSystem(systemId, (s) => s?.status);
  const { connection } = hub.useHubStatus();
  const now = useNow();
  const sorted = useMemo(
    () => sortMonitors(list, () => systemStatus, now),
    [list, systemStatus, now],
  );
  if (sorted.length === 0) return null;
  const online = connection === 'live' || connection === 'polling';
  const stale = !status.loaded || !online;
  // Offline, the screen's own banner says why; online, a failed load is this section's own.
  const problem =
    online && !status.loaded && status.problem && status.problem !== 'cancelled'
      ? status.problem
      : null;
  return (
    <View style={styles.section}>
      <AppText variant="headline" accessibilityRole="header">
        {text.sectionTitle}
      </AppText>
      {problem ? (
        <AppText variant="caption" color="attention" accessibilityRole="alert">
          {text.sectionProblem(problem)}
        </AppText>
      ) : null}
      {sorted.map((monitor) => (
        <MonitorRow
          key={monitor.id}
          monitor={monitor}
          systemStatus={systemStatus}
          stale={stale}
          now={now}
          onPress={openMonitor}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ section: { gap: space.sm } });
