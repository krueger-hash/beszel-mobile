import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { ChartScrubGroup } from '@/components/chart/scrub';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { ChartSkeleton, Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { SystemMonitors } from '@/features/monitors';
import { TimeRangePicker } from '@/components/time-range-picker';
import { timeRanges, type TimeRange } from '@/components/time-range';
import { ServicesSection } from '@/features/services';
import { UpdatesSection } from '@/features/updates';
import {
  history as hubHistory,
  hub,
  type ConnectionState,
  type System,
  type SystemHistory,
} from '@/hub';
import { StorageSections } from '@/features/storage-health';
import { seriesColors, space } from '@/theme/tokens';
import { usePalette, useScheme } from '@/theme/use-palette';

import { ChartCard } from './chart-card';
import { buildCharts, reuseUnchanged, type ChartSpec } from './chart-specs';
import { Facts } from './facts';
import { Header } from './header';
import { DEFAULT_RANGE, useRangePreference } from './range-preference';
import { strings } from './strings';
import { UsageRings } from './usage-rings';

export interface SystemDetailScreenProps {
  systemId: string;
  /** False while another screen covers this one: live data stops. Default true. */
  active?: boolean;
  onBack: () => void;
}

/** The 1 minute range needs agent 0.13 or newer, as on the web dashboard. */
export function supportsLiveRange(agentVersion: string | null): boolean {
  if (!agentVersion) return true;
  const [major = 0, minor = 0] = agentVersion.replace(/^v/, '').split('.').map(Number);
  return major > 0 || minor >= 13;
}

const longRanges: readonly TimeRange[] = timeRanges.filter((r) => r !== '1m');

const staleConnections: Partial<Record<ConnectionState, string>> = {
  unreachable: strings.stale.unreachable,
  reconnecting: strings.stale.reconnecting,
  polling: strings.stale.polling,
  signInRequired: strings.stale.signInRequired,
  background: strings.stale.background,
};

/** States in which no session can load anything for now. */
const offline: readonly ConnectionState[] = ['unreachable', 'signInRequired', 'background', 'none'];

/** One system: its rings, a time range, every chart it has data for, and its facts. */
export function SystemDetailScreen({ systemId, active = true, onBack }: SystemDetailScreenProps) {
  const system = hub.useSystem(systemId);
  const status = hub.useHubStatus();
  const canPause = hub.useCanPauseSystems();
  const [chosenRange, setRange] = useRangePreference();
  const ranges: readonly TimeRange[] = supportsLiveRange(system?.agentVersion ?? null)
    ? timeRanges
    : longRanges;
  const range = ranges.includes(chosenRange) ? chosenRange : DEFAULT_RANGE;
  const history = hubHistory.useSystemHistory(systemId, range, { active });
  const [mountedAt] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const scheme = useScheme();

  // Charts whose data did not change keep their spec, so their cards skip rendering.
  const chartInputs = { stats: history.stats, containers: history.containers, palette, scheme };
  const [built, setBuilt] = useState(() => ({
    ...chartInputs,
    charts: buildCharts(chartInputs.stats, chartInputs.containers, {
      palette,
      series: seriesColors[scheme],
    }),
  }));
  let charts = built.charts;
  if (
    built.stats !== chartInputs.stats ||
    built.containers !== chartInputs.containers ||
    built.palette !== palette ||
    built.scheme !== scheme
  ) {
    charts = reuseUnchanged(
      built.charts,
      buildCharts(chartInputs.stats, chartInputs.containers, {
        palette,
        series: seriesColors[scheme],
      }),
    );
    setBuilt({ ...chartInputs, charts });
  }

  const name = system?.name ?? '';
  const act = useCallback(
    async (action: 'pause' | 'resume') => {
      setBusy(true);
      setActionError(null);
      const result =
        action === 'pause' ? await hub.pauseSystem(systemId) : await hub.resumeSystem(systemId);
      setBusy(false);
      if (!result.ok) setActionError(strings.pause.failed(action, result.problem));
    },
    [systemId],
  );
  // A second tap while the question is open would ask twice.
  const confirming = useRef(false);
  const togglePause = useCallback(() => {
    if (!system || confirming.current) return;
    if (system.status === 'paused') {
      void act('resume');
      return;
    }
    confirming.current = true;
    const done = () => {
      confirming.current = false;
    };
    Alert.alert(
      strings.pause.confirmTitle(system.name),
      strings.pause.confirmMessage,
      [
        { text: strings.pause.cancel, style: 'cancel', onPress: done },
        {
          text: strings.pause.confirm,
          style: 'destructive',
          onPress: () => {
            done();
            void act('pause');
          },
        },
      ],
      { cancelable: true, onDismiss: done },
    );
  }, [act, system]);

  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
  };
  const background = { backgroundColor: palette.background };

  if (!system) {
    // Only a load in this session can tell that the system is gone; saved data may be old.
    const loaded = status.connection === 'live' || status.connection === 'polling';
    let body: ReactElement;
    if (loaded) {
      body = (
        <EmptyState
          title={strings.removed.title}
          message={strings.removed.message}
          action={{ label: strings.removed.action, onPress: onBack }}
        />
      );
    } else if (offline.includes(status.connection)) {
      body = (
        <ErrorState
          title={strings.stale.unreachable}
          message={strings.charts.savedNothingMessage}
          onRetry={() => hub.refresh()}
        />
      );
    } else {
      body = (
        <View style={styles.gap} accessibilityLabel={strings.loading}>
          <Skeleton width={172} height={172} borderRadius={86} style={styles.center} />
          <ChartSkeleton />
        </View>
      );
    }
    return (
      <View style={[styles.flex, background, padding, styles.content]}>
        <Header name={name} system={undefined} onBack={onBack} onTogglePause={null} busy={false} />
        {body}
      </View>
    );
  }

  const staleReason = staleConnections[status.connection];
  const savedAt = history.confirmedAt ?? status.dataTime;
  const end = history.confirmedAt ?? status.dataTime ?? mountedAt;

  const header = (
    <View style={styles.gap}>
      <Header
        name={name}
        system={system}
        onBack={onBack}
        onTogglePause={canPause ? togglePause : null}
        busy={busy}
      />
      {actionError && (
        <AppText color="down" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {actionError}
        </AppText>
      )}
      {staleReason && savedAt !== null && (
        <StaleBanner savedAt={savedAt} reason={staleReason} onRetry={() => hub.refresh()} />
      )}
      {system.status !== 'up' && (
        <AppText color={system.status === 'down' ? 'down' : 'textMuted'}>
          {strings.notice[system.status]}
        </AppText>
      )}
      <UsageRings system={system} />
      <ServicesSection system={system} active={active} />
      <UpdatesSection system={system} />
      <TimeRangePicker value={range} onChange={setRange} ranges={ranges} />
      <ChartsState
        range={range}
        system={system}
        history={history}
        charts={charts}
        offline={offline.includes(status.connection)}
        // While connecting, the live feed is on its way: only polling and offline rule it out.
        live={status.connection !== 'polling' && !offline.includes(status.connection)}
      />
    </View>
  );

  const showCharts = chartsVisible(range, system, history, charts);
  return (
    <View style={[styles.flex, background]}>
      <ChartScrubGroup end={end}>
        <FlatList
          data={showCharts ? charts : []}
          keyExtractor={(spec) => spec.key}
          renderItem={({ item }) => <ChartCard spec={item} range={range} />}
          ListHeaderComponent={header}
          ListFooterComponent={
            <View style={styles.gap}>
              <StorageSections systemId={systemId} active={active} />
              <SystemMonitors systemId={systemId} active={active} />
              <Facts system={system} />
            </View>
          }
          contentContainerStyle={[styles.content, padding]}
          initialNumToRender={3}
          maxToRenderPerBatch={3}
          windowSize={9}
        />
      </ChartScrubGroup>
    </View>
  );
}

function inRange(history: SystemHistory): boolean {
  return history.stats.length > 0;
}

function chartsVisible(
  range: TimeRange,
  system: System,
  history: SystemHistory,
  charts: readonly ChartSpec[],
): boolean {
  if (range === '1m' && system.status !== 'up') return false;
  return inRange(history) && charts.length > 0;
}

/** What stands in for the charts while there are none to show. */
function ChartsState({
  range,
  system,
  history,
  charts,
  offline,
  live,
}: {
  range: TimeRange;
  system: System;
  history: SystemHistory;
  charts: readonly ChartSpec[];
  offline: boolean;
  live: boolean;
}) {
  if (range === '1m' && system.status !== 'up') {
    return (
      <EmptyState
        icon="cloudOff"
        title={strings.charts.liveNeedsUp}
        message={strings.charts.liveNeedsUpMessage}
      />
    );
  }
  if (chartsVisible(range, system, history, charts)) return null;
  if (history.status === 'failed') {
    return (
      <ErrorState
        title={strings.charts.failed}
        message={strings.charts.failedMessage}
        onRetry={() => hub.refresh()}
      />
    );
  }
  if (history.status === 'loading') {
    // The 1 minute range arrives only over the live connection.
    if (range === '1m' && !live) {
      return (
        <EmptyState
          icon="cloudOff"
          title={strings.charts.liveNeedsConnection}
          message={strings.charts.liveNeedsUpMessage}
        />
      );
    }
    if (offline) {
      return (
        <EmptyState
          icon="cloudOff"
          title={strings.charts.savedNothing}
          message={strings.charts.savedNothingMessage}
        />
      );
    }
    return (
      <View style={styles.gap} accessibilityLabel={strings.loading}>
        <ChartSkeleton height={120} />
        <ChartSkeleton />
      </View>
    );
  }
  return (
    <EmptyState
      icon="search"
      title={strings.charts.noData}
      message={strings.charts.noDataMessage}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, gap: space.lg },
  gap: { gap: space.lg },
  center: { alignSelf: 'center' },
});
