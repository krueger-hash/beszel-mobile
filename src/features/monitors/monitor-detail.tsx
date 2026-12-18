import { router, useIsFocused } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { formatDate, formatEventTime } from '@/components/format';
import { Icon } from '@/components/icon';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { hub, monitors, type NetworkMonitor, type SystemStatus } from '@/hub';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import {
  certificateLevel,
  certificateWords,
  formatLoss,
  formatResponse,
  highLoss,
  monitorLabel,
  statusWords,
  toneOf,
} from './model';
import { MonitorCharts } from './monitor-charts';
import { certificateColor, toneColor } from './monitor-row';
import { BackButton, goBack } from './monitors-screen';
import { text } from './text';
import { useNow } from './use-now';

const back = () => goBack('/monitors');

/** One network monitor: target and kind, status, last hour, certificate and charts. Read only. */
export function MonitorDetail({ id }: { id: string }) {
  // Stays mounted under screens opened from here: live only while shown.
  monitors.useLive(useIsFocused());
  const live = monitors.useMonitor(id);
  const status = monitors.useStatus();
  const { connection } = hub.useHubStatus();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const now = useNow();

  // Keep showing a monitor that disappeared, marked as gone.
  const [last, setLast] = useState<NetworkMonitor | undefined>(live);
  if (live && live !== last) setLast(live);
  const monitor = live ?? last;
  const gone = !live && last !== undefined;

  const system = hub.useSystem(monitor?.systemId ?? '', (s) =>
    s ? { name: s.name, status: s.status } : null,
  );

  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };
  const background = { backgroundColor: palette.background };

  if (!monitor) {
    const offline = connection === 'unreachable' || connection === 'signInRequired';
    return (
      <View style={[styles.flex, padding, background, styles.gap]}>
        <BackButton onPress={back} />
        {status.loaded ? (
          <EmptyState
            icon="search"
            title={text.gone.title}
            message={text.gone.message}
            action={{ label: text.gone.action, onPress: back }}
          />
        ) : status.problem && status.problem !== 'cancelled' ? (
          <ErrorState {...text.problem(status.problem)} onRetry={() => void monitors.refresh()} />
        ) : offline ? (
          <ErrorState
            title={text.unreachable.title}
            message={text.unreachable.message}
            onRetry={() => {
              hub.refresh();
              void monitors.refresh();
            }}
          />
        ) : (
          <View accessible accessibilityLabel={text.loading} style={styles.gap}>
            <Skeleton height={28} width="60%" />
            <Skeleton height={16} width="40%" />
            <Skeleton height={140} borderRadius={radius.card} />
          </View>
        )}
      </View>
    );
  }

  const fresh = status.loaded && (connection === 'live' || connection === 'polling');
  const systemStatus = system?.status;
  const tone = toneOf(monitor, systemStatus, now);

  return (
    <ScrollView style={background} contentContainerStyle={[padding, styles.gap]}>
      <BackButton onPress={back} />
      <View>
        <AppText variant="title" accessibilityRole="header" selectable>
          {monitorLabel(monitor)}
        </AppText>
        <AppText color={toneColor[tone]}>{statusWords(monitor, systemStatus)}</AppText>
      </View>
      {gone ? (
        <Card tone="attention">
          <AppText color="attention">{text.goneBanner}</AppText>
        </Card>
      ) : !fresh && status.dataTime !== null ? (
        <StaleBanner
          savedAt={status.dataTime}
          now={now}
          reason={text.staleReason(connection)}
          onRetry={() => {
            hub.refresh();
            void monitors.refresh();
          }}
        />
      ) : null}
      <Facts monitor={monitor} system={system} />
      <LastHour monitor={monitor} checked={tone !== 'muted'} />
      <Certificate monitor={monitor} systemStatus={systemStatus} now={now} />
      <MonitorCharts monitor={monitor} />
      <AppText variant="caption" color="textMuted" style={styles.note}>
        {text.readOnlyNote}
      </AppText>
    </ScrollView>
  );
}

function Facts({
  monitor,
  system,
}: {
  monitor: NetworkMonitor;
  system: { name: string; status: SystemStatus } | null;
}) {
  const palette = usePalette();
  const systemName = system?.name ?? text.unknownSystem;
  return (
    <Card style={styles.facts}>
      <Pressable
        onPress={() => router.push({ pathname: '/system/[id]', params: { id: monitor.systemId } })}
        accessibilityRole="link"
        accessibilityLabel={`${text.facts.system}: ${systemName}`}
        accessibilityHint={text.openSystemHint}
        style={({ pressed }) => [styles.fact, styles.factLink, pressed && styles.pressed]}>
        <View style={styles.flex}>
          <AppText variant="caption" color="textMuted">
            {text.facts.system}
          </AppText>
          <AppText style={styles.factValue}>{systemName}</AppText>
        </View>
        <Icon name="chevronRight" color={palette.textMuted} size={18} />
      </Pressable>
      <Fact label={text.facts.target} value={monitor.target} />
      <Fact label={text.facts.kind} value={text.kind[monitor.kind]} />
      {monitor.port !== null ? <Fact label={text.facts.port} value={String(monitor.port)} /> : null}
      {monitor.dnsServer ? <Fact label={text.facts.dnsServer} value={monitor.dnsServer} /> : null}
      {monitor.intervalSeconds ? (
        <Fact
          label={text.facts.interval}
          value={text.facts.intervalValue(monitor.intervalSeconds)}
        />
      ) : null}
      {monitor.updatedAt !== null ? (
        <Fact label={text.facts.lastResult} value={formatEventTime(monitor.updatedAt)} />
      ) : null}
    </Card>
  );
}

function LastHour({ monitor, checked }: { monitor: NetworkMonitor; checked: boolean }) {
  const ms = (value: number | null) => (value === null ? '–' : formatResponse(value));
  const lossy = checked && highLoss(monitor);
  return (
    <Card tone={lossy ? 'attention' : 'normal'} style={styles.facts}>
      <AppText variant="headline" accessibilityRole="header">
        {text.hour.title}
      </AppText>
      <View style={styles.grid}>
        <Fact label={text.hour.average} value={ms(monitor.averageResponse1hMs)} />
        <Fact label={text.hour.min} value={ms(monitor.minResponse1hMs)} />
        <Fact label={text.hour.max} value={ms(monitor.maxResponse1hMs)} />
        <Fact
          label={text.hour.loss}
          value={monitor.loss1hPercent === null ? '–' : formatLoss(monitor.loss1hPercent)}
          color={lossy ? 'attention' : undefined}
        />
      </View>
    </Card>
  );
}

function Certificate({
  monitor,
  systemStatus,
  now,
}: {
  monitor: NetworkMonitor;
  systemStatus: SystemStatus | undefined;
  now: number;
}) {
  const cert = monitor.certificate;
  if (!cert && monitor.kind !== 'https') return null;
  const level = certificateLevel(monitor, now);
  // A paused monitor or system is not checked: its certificate days still count down.
  const checked = toneOf(monitor, systemStatus, now) !== 'muted';
  const tone = !checked || level === 'ok' ? 'normal' : level === 'critical' ? 'down' : 'attention';
  return (
    <Card tone={tone} style={styles.facts}>
      <AppText variant="headline" accessibilityRole="header">
        {text.certificate.title}
      </AppText>
      {cert ? (
        <>
          <AppText color={certificateColor[level] ?? 'text'} style={styles.factValue}>
            {certificateWords(cert.expiresAt, now)}
          </AppText>
          <AppText color="textMuted">
            {text.certificate.expiresOn(formatDate(cert.expiresAt, now))}
          </AppText>
          {cert.issuer ? <Fact label={text.certificate.issuer} value={cert.issuer} /> : null}
        </>
      ) : (
        <AppText color="textMuted">–</AppText>
      )}
      {monitor.skipsTlsCheck ? (
        <AppText color="attention">{text.certificate.unchecked}</AppText>
      ) : null}
    </Card>
  );
}

function Fact({ label, value, color }: { label: string; value: string; color?: 'attention' }) {
  return (
    <View style={styles.fact}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <AppText selectable color={color} style={styles.factValue}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.md },
  facts: { gap: space.xs },
  fact: { paddingVertical: space.xs, gap: 2, minWidth: 120, flexGrow: 1 },
  factLink: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center' },
  factValue: { fontFamily: font.medium },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg },
  note: { textAlign: 'center', marginTop: space.sm },
  pressed: { opacity: 0.6 },
});
