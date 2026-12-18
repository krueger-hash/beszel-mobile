/**
 * The Alerts tab: active alerts first (down in red, others amber, in words with how long),
 * then resolved history newest first, loading older entries while scrolling, then quiet hours.
 */
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { useFloatingBarClearance } from '@/components/floating-bar';
import { formatDuration, formatEventTime } from '@/components/format';
import { ListRow } from '@/components/list-row';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { alerts, hub, type ActiveAlert, type AlertHistoryEntry } from '@/hub';
import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { describeActive, describeEntry } from './describe';
import { QuietHoursList } from './quiet-hours-list';
import { strings } from './strings';
import { useNow } from './use-now';

const openSystem = (id: string) => router.push({ pathname: '/system/[id]', params: { id } });

function ActiveAlertCard({ active, now }: { active: ActiveAlert; now: number }) {
  const system = hub.useSystem(active.systemId);
  const words = describeActive(active, system, now);
  const systemName = system?.name ?? strings.unknownSystem;
  const time = active.since === null ? null : formatEventTime(active.since, now);
  const state =
    words.tone === 'down' ? strings.statusDownAccessibility : strings.attentionAccessibility;
  return (
    <Card
      tone={words.tone}
      onPress={() => openSystem(active.systemId)}
      accessibilityLabel={[
        state,
        systemName,
        words.title,
        words.detail,
        time && strings.activeSince(time),
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={strings.activeHint}>
      <View style={styles.cardTop}>
        <AppText variant="caption" color="textMuted" style={styles.flex} numberOfLines={1}>
          {systemName}
        </AppText>
        {time ? (
          <AppText variant="caption" color="textMuted">
            {time}
          </AppText>
        ) : null}
      </View>
      <AppText variant="title" style={styles.cardTitle}>
        {words.title}
      </AppText>
      <AppText variant="caption" color={words.tone === 'down' ? 'down' : 'attention'}>
        {words.detail}
      </AppText>
    </Card>
  );
}

function HistoryRow({ entry, now }: { entry: AlertHistoryEntry; now: number }) {
  const systemName = hub.useSystem(entry.systemId, (s) => s?.name);
  const name = systemName ?? entry.systemName ?? strings.unknownSystem;
  const duration = formatDuration(((entry.resolvedAt ?? now) - entry.startedAt) / 1000);
  return (
    <ListRow
      title={describeEntry(entry)}
      subtitle={strings.resolvedAfter(name, duration)}
      detail={formatEventTime(entry.startedAt, now)}
      onPress={() => openSystem(entry.systemId)}
      accessibilityHint={strings.activeHint}
    />
  );
}

function LoadingAlerts() {
  return (
    <View accessible accessibilityLabel={strings.loading} style={styles.section}>
      <Skeleton height={112} borderRadius={24} />
      <Skeleton height={112} borderRadius={24} />
      <Skeleton height={64} borderRadius={20} />
    </View>
  );
}

export function AlertsScreen() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useFloatingBarClearance();
  const now = useNow();
  const activeHub = hub.useActiveHub();
  const { connection, dataTime } = hub.useHubStatus();
  const allAlerts = alerts.useAlerts();
  const active = alerts.useActiveAlerts();
  const history = alerts.useHistory();
  const resolved = useMemo(
    () => history.entries.filter((e) => e.resolvedAt !== null),
    [history.entries],
  );

  const hasData = dataTime !== null;
  const stale = hasData && connection !== 'live';

  const header = (
    <View style={styles.section}>
      <AppText variant="largeTitle" accessibilityRole="header">
        {strings.title}
      </AppText>
      {stale ? (
        <StaleBanner
          savedAt={dataTime}
          reason={strings.staleReason[connection] ?? strings.staleReason.unreachable}
          onRetry={connection === 'unreachable' ? () => hub.refresh() : undefined}
          now={now}
        />
      ) : null}
    </View>
  );

  const padding = {
    paddingTop: insets.top + space.xl,
    paddingBottom: bottom,
    paddingHorizontal: space.lg,
  };

  if (!activeHub || (!hasData && connection !== 'live')) {
    let body;
    if (!activeHub) {
      body = <EmptyState icon="alerts" title={strings.noHub} message={strings.noHubMessage} />;
    } else if (connection === 'signInRequired') {
      body = <ErrorState title={strings.signInRequired} message={strings.signInRequiredMessage} />;
    } else if (connection === 'unreachable' || connection === 'polling') {
      body = (
        <ErrorState
          title={strings.unreachable}
          message={strings.unreachableMessage}
          onRetry={() => hub.refresh()}
        />
      );
    } else {
      body = <LoadingAlerts />;
    }
    return (
      <View style={[styles.flex, { backgroundColor: palette.background }, padding]}>
        {header}
        {body}
      </View>
    );
  }

  const top = (
    <View style={styles.listHeader}>
      {header}
      <View style={styles.actions}>
        <Button label={strings.addAlert} onPress={() => router.push('/alerts/edit')} />
        <Button
          label={strings.quietHoursButton}
          onPress={() => router.push('/alerts/quiet-hours')}
        />
      </View>
      {active.length > 0 ? (
        <View style={styles.section}>
          {active.map((a) => (
            <ActiveAlertCard key={a.key} active={a} now={now} />
          ))}
        </View>
      ) : allAlerts.length === 0 ? (
        <EmptyState
          icon="alerts"
          title={strings.noAlertsSetUp}
          message={strings.noAlertsSetUpMessage}
        />
      ) : (
        <Card>
          <AppText variant="headline">{strings.noActiveAlerts}</AppText>
          <AppText color="textMuted">{strings.noActiveAlertsMessage}</AppText>
        </Card>
      )}
      <AppText variant="title" accessibilityRole="header" style={styles.heading}>
        {strings.resolvedHeading}
      </AppText>
      {!history.loaded ? (
        <Skeleton height={64} borderRadius={20} />
      ) : resolved.length === 0 ? (
        <AppText color="textMuted">{strings.noHistory}</AppText>
      ) : null}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {history.loadingOlder ? (
        <View style={styles.older} accessible accessibilityLabel={strings.loadingOlder}>
          <ActivityIndicator color={palette.textMuted} />
        </View>
      ) : history.olderFailed ? (
        <View style={styles.older}>
          <AppText color="textMuted">{strings.olderFailed}</AppText>
          <Button label={strings.tryAgain} onPress={() => void alerts.loadOlderHistory()} />
        </View>
      ) : null}
      {!history.hasMore || history.olderFailed ? <QuietHoursList now={now} /> : null}
    </View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      <FlashList
        data={resolved}
        keyExtractor={(entry) => entry.id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <HistoryRow entry={item} now={now} />
          </View>
        )}
        ListHeaderComponent={top}
        ListFooterComponent={footer}
        onEndReached={() => {
          if (!history.olderFailed) void alerts.loadOlderHistory();
        }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={padding}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: space.md },
  listHeader: { gap: space.lg, paddingBottom: space.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  heading: { marginTop: space.sm },
  cardTop: { flexDirection: 'row', gap: space.sm },
  cardTitle: { fontSize: 19, marginTop: space.xs, marginBottom: space.xs },
  row: { paddingBottom: space.sm },
  footer: { gap: space.lg, paddingTop: space.md },
  older: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
});
