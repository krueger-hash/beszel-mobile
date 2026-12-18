import { router, useIsFocused } from 'expo-router';
import { useMemo, type ReactElement } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Icon } from '@/components/icon';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { hub, monitors } from '@/hub';
import { radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { sortMonitors } from './model';
import { MonitorRow } from './monitor-row';
import { openMonitor } from './open';
import { text } from './text';
import { useNow } from './use-now';

export const goBack = (fallback: '/settings' | '/monitors') =>
  router.canGoBack() ? router.back() : router.replace(fallback);

/** Every network monitor of the active hub, problems first, as the dashboard's monitors page. */
export function MonitorsScreen() {
  // Stays mounted under a monitor opened from here: live only while shown.
  monitors.useLive(useIsFocused());
  const all = monitors.useAll();
  const status = monitors.useStatus();
  const names = hub.useSystemNames();
  const statuses = hub.useSystemStatuses();
  const { connection, dataTime: hubDataTime } = hub.useHubStatus();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const now = useNow();

  const sorted = useMemo(
    () =>
      sortMonitors(
        Object.values(all),
        (id) => statuses[id],
        now,
        (id) => names[id] ?? '',
      ),
    [all, statuses, names, now],
  );

  const fresh = status.loaded && (connection === 'live' || connection === 'polling');
  const savedAt = status.dataTime ?? hubDataTime;
  const offline = connection === 'unreachable' || connection === 'signInRequired';

  let body: ReactElement | null = null;
  if (sorted.length === 0) {
    if (status.loaded) {
      body = <EmptyState icon="search" title={text.empty.title} message={text.empty.message} />;
    } else if (status.problem && status.problem !== 'cancelled') {
      const { title, message } = text.problem(status.problem);
      body = <ErrorState title={title} message={message} onRetry={() => void monitors.refresh()} />;
    } else if (offline) {
      body = (
        <ErrorState
          title={text.unreachable.title}
          message={text.unreachable.message}
          onRetry={() => {
            hub.refresh();
            void monitors.refresh();
          }}
        />
      );
    } else {
      body = (
        <View accessible accessibilityLabel={text.loading} style={styles.gap}>
          <Skeleton height={76} borderRadius={radius.card - 4} />
          <Skeleton height={76} borderRadius={radius.card - 4} />
          <Skeleton height={76} borderRadius={radius.card - 4} />
        </View>
      );
    }
  }

  const header = (
    <View style={styles.gap}>
      <BackButton onPress={() => goBack('/settings')} />
      <AppText variant="largeTitle" accessibilityRole="header">
        {text.title}
      </AppText>
      {!fresh && sorted.length > 0 && savedAt !== null ? (
        <StaleBanner
          savedAt={savedAt}
          now={now}
          reason={text.staleReason(connection)}
          onRetry={() => {
            hub.refresh();
            void monitors.refresh();
          }}
        />
      ) : null}
      {status.problem && status.problem !== 'cancelled' && sorted.length > 0 ? (
        <AppText color="attention" accessibilityRole="alert">
          {text.problem(status.problem).title}
        </AppText>
      ) : null}
      {body}
    </View>
  );

  return (
    <FlatList
      style={{ backgroundColor: palette.background }}
      data={sorted}
      keyExtractor={(m) => m.id}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
      ListFooterComponent={
        sorted.length > 0 ? (
          <AppText variant="caption" color="textMuted" style={styles.footer}>
            {text.readOnlyNote}
          </AppText>
        ) : undefined
      }
      ItemSeparatorComponent={Separator}
      contentContainerStyle={{
        paddingTop: insets.top + space.md,
        paddingBottom: insets.bottom + space.xl,
        paddingHorizontal: space.lg,
      }}
      renderItem={({ item }) => (
        <MonitorRow
          monitor={item}
          systemStatus={statuses[item.systemId]}
          systemName={names[item.systemId] || text.unknownSystem}
          stale={!fresh}
          now={now}
          onPress={openMonitor}
        />
      )}
    />
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

export function BackButton({ onPress }: { onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={text.back}
      style={({ pressed }) => [
        styles.back,
        { backgroundColor: palette.card },
        pressed && styles.pressed,
      ]}>
      <Icon name="back" color={palette.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space.md },
  headerSpace: { marginBottom: space.md },
  separator: { height: space.sm },
  footer: { marginTop: space.lg, textAlign: 'center' },
  back: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
});
