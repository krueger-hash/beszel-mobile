/** The user's quiet hours as rows, each saying in words whether the hub is quiet now. */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { ListRow } from '@/components/list-row';
import { Skeleton } from '@/components/skeleton';
import { alerts, hub, quietHoursSchedule, type QuietHours } from '@/hub';
import { space } from '@/theme/tokens';

import { describeQuietHours, quietHoursState } from './describe';
import { strings } from './strings';

function QuietHoursRow({ window, now }: { window: QuietHours; now: number }) {
  const systemName = hub.useSystem(window.systemId ?? '', (s) => s?.name);
  const schedule = quietHoursSchedule(window, now);
  const state = quietHoursState(schedule);
  const target =
    window.systemId === null ? strings.allSystems : (systemName ?? strings.unknownSystem);
  return (
    <ListRow
      title={describeQuietHours(schedule, now)}
      subtitle={state ? `${target}. ${state}` : target}
      onPress={() => router.push(`/alerts/quiet-hours/${encodeURIComponent(window.id)}`)}
    />
  );
}

export function QuietHoursList({ now, heading = true }: { now: number; heading?: boolean }) {
  const { windows, loaded } = alerts.useQuietHours();
  return (
    <View style={styles.section}>
      {heading ? (
        <AppText variant="title" accessibilityRole="header">
          {strings.quietHoursHeading}
        </AppText>
      ) : null}
      <AppText color="textMuted">{strings.quietHoursExplain}</AppText>
      {!loaded ? (
        <Skeleton height={64} borderRadius={20} />
      ) : windows.length === 0 ? (
        <AppText color="textMuted">{strings.noQuietHours}</AppText>
      ) : (
        windows.map((w) => <QuietHoursRow key={w.id} window={w} now={now} />)
      )}
      <Button
        label={strings.addQuietHours}
        onPress={() => router.push('/alerts/quiet-hours/new')}
      />
    </View>
  );
}

const styles = StyleSheet.create({ section: { gap: space.sm } });
