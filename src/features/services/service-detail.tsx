import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { formatBytes, formatDuration, formatNumber } from '@/components/format';
import { SegmentedControl } from '@/components/segmented-control';
import { Skeleton } from '@/components/skeleton';
import { toLogBlocks, type LogBlock } from '@/features/containers/logs';
import { useDetail } from '@/features/containers/use-detail';
import { hub, services, type DetailProblem, type ServiceDetails } from '@/hub';
import { font, radius, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { stateWords, toneOf } from './model';
import { BackButton, TitleBlock } from './screen-parts';
import { text } from './text';

type Tab = 'info' | 'logs';
const tabs: Tab[] = ['info', 'logs'];

type Item = { kind: 'body'; key: string } | { kind: 'log'; key: string; block: LogBlock };

/**
 * One systemd service: its state as last reported, what systemd says about it now, and its
 * journal. Details and logs are held in memory only.
 */
export function ServiceDetail({ systemId, name }: { systemId: string; name: string }) {
  const active = useIsFocused();
  const list = services.useServices(systemId, active);
  const systemName = hub.useSystem(systemId, (s) => s?.name ?? null);
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const [tab, setTab] = useState<Tab>('info');
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(new Set(['info']));
  const listRef = useRef<FlatList<Item>>(null);

  const service = list.data?.find((s) => s.name === name);
  const gone = list.loaded && !service;
  const ref = useMemo(() => ({ systemId, name }), [systemId, name]);
  // With the hub in the key, a screen kept under another never shows an earlier hub's answer.
  const hubId = hub.useActiveHub()?.id ?? null;
  const key = hubId === null ? null : `${hubId}/${systemId}/${name}`;
  const details = useDetail(key, () => services.fetchDetails(ref));
  const logs = useDetail(key !== null && visited.has('logs') ? key : null, () =>
    services.fetchLogs(ref),
  );
  const logData = logs.phase === 'ready' && logs.data.available ? logs.data.text : null;
  const { blocks, lines } = useMemo(() => toLogBlocks(logData ?? ''), [logData]);

  useEffect(() => {
    if (tab !== 'logs' || logData === null) return;
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 50);
    return () => clearTimeout(timer);
  }, [logData, tab]);

  const chooseTab = (next: Tab) => {
    setTab(next);
    setVisited((v) => (v.has(next) ? v : new Set([...v, next])));
  };
  const fallback = () => router.replace({ pathname: '/services/[systemId]', params: { systemId } });

  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };
  const tone = service ? toneOf(service) : 'normal';

  const header = (
    <View style={styles.gap}>
      <BackButton fallback={fallback} />
      <View>
        <TitleBlock title={name} subtitle={systemName ?? undefined} />
        {service ? (
          <AppText color={tone === 'normal' ? 'textMuted' : tone}>
            {text.reportedAs(stateWords(service))}
          </AppText>
        ) : null}
      </View>
      {gone ? (
        <Card tone="attention">
          <AppText color="attention">{text.goneBanner}</AppText>
        </Card>
      ) : null}
      <SegmentedControl
        segments={tabs.map((t) => ({
          value: t,
          label: text.tabs[t],
          accessibilityLabel: text.tabsSpoken[t],
        }))}
        value={tab}
        onChange={chooseTab}
      />
      {tab === 'logs' && logs.phase === 'ready' && logs.data.available ? (
        <View style={styles.logBar}>
          <AppText variant="caption" color="textMuted" style={styles.flex}>
            {text.logs.lines(lines)}
          </AppText>
          <Button
            label={logs.refreshing ? text.logs.refreshing : text.logs.refresh}
            onPress={logs.reload}
            disabled={logs.refreshing}
          />
          <Button
            label={text.logs.jumpToEnd}
            onPress={() => listRef.current?.scrollToEnd({ animated: false })}
          />
        </View>
      ) : null}
      {tab === 'logs' && logs.phase === 'ready' && logs.failed ? (
        <AppText variant="caption" color="attention" accessibilityRole="alert">
          {text.logs.refreshFailed(text.problem(logs.failed).title)}
        </AppText>
      ) : null}
      {tab === 'logs' && logs.phase === 'ready' && logs.data.available && logs.data.olderOmitted ? (
        <AppText variant="caption" color="textMuted">
          {text.logs.olderOmitted}
        </AppText>
      ) : null}
    </View>
  );

  const body = () => {
    const state = tab === 'info' ? details : logs;
    if (state.phase === 'loading') {
      return (
        <View accessible accessibilityLabel={text.detailLoading} style={styles.gap}>
          <Skeleton height={18} width="50%" />
          <Skeleton height={120} borderRadius={radius.card} />
        </View>
      );
    }
    if (state.phase === 'failed') return <Problem problem={state.problem} onRetry={state.reload} />;
    if (tab === 'info' && details.phase === 'ready') {
      return <DetailsView details={details.data} />;
    }
    if (logs.phase === 'ready' && !logs.data.available) {
      return (
        <EmptyState
          icon="cloudOff"
          title={text.logs.unavailableTitle}
          message={text.logs.unavailableMessage}
        />
      );
    }
    return <EmptyState icon="search" title={text.logs.empty} />;
  };

  const items: Item[] =
    tab === 'logs' && blocks.length > 0
      ? blocks.map((block) => ({ kind: 'log', key: block.key, block }))
      : [{ kind: 'body', key: tab }];

  return (
    <FlatList
      ref={listRef}
      style={{ backgroundColor: palette.background }}
      data={items}
      keyExtractor={(item) => item.key}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
      ListFooterComponent={
        <AppText variant="caption" color="textMuted" style={styles.note}>
          {text.secretNote}
        </AppText>
      }
      contentContainerStyle={padding}
      initialNumToRender={8}
      windowSize={7}
      renderItem={({ item, index }) =>
        item.kind === 'body' ? (
          body()
        ) : (
          <View
            style={[
              styles.logBlock,
              { backgroundColor: palette.card },
              index === 0 && styles.logFirst,
              index === items.length - 1 && styles.logLast,
            ]}>
            <AppText selectable style={styles.mono}>
              {item.block.text}
            </AppText>
          </View>
        )
      }
    />
  );
}

function Problem({ problem, onRetry }: { problem: DetailProblem; onRetry: () => void }) {
  const { title, message } = text.problem(problem);
  if (problem === 'detailsUnavailable' || problem === 'notFound') {
    return <EmptyState icon="cloudOff" title={title} message={message} />;
  }
  return <ErrorState title={title} message={message} onRetry={onRetry} />;
}

type Row = { label: string; value: string | null };

const f = text.fields;
const joined = (values: readonly string[]) => (values.length > 0 ? values.join(', ') : null);
const time = (ms: number | null) => (ms === null ? null : new Date(ms).toLocaleString());

/** The parts of a service's details worth showing, in groups; empty values are left out. */
export function detailSections(d: ServiceDetails): { title: string; rows: Row[] }[] {
  const bootState =
    d.unitFileState && d.unitFilePreset
      ? `${d.unitFileState} (${f.preset(d.unitFilePreset)})`
      : d.unitFileState;
  const activeState =
    d.activeState && d.subState ? `${d.activeState} (${d.subState})` : d.activeState;
  const tasks =
    d.tasks === null
      ? null
      : d.tasksLimit !== null
        ? f.tasksOf(formatNumber(d.tasks), formatNumber(d.tasksLimit))
        : formatNumber(d.tasks);
  const memoryLimit =
    d.memoryLimitBytes === 'unlimited'
      ? f.unlimited
      : d.memoryLimitBytes === null
        ? null
        : formatBytes(d.memoryLimitBytes);
  const cpuTime =
    d.cpuTimeSeconds === null
      ? null
      : d.cpuTimeSeconds < 1
        ? `${formatNumber(d.cpuTimeSeconds * 1000, 0)} ms`
        : d.cpuTimeSeconds < 60
          ? `${formatNumber(d.cpuTimeSeconds, 1)} s`
          : formatDuration(d.cpuTimeSeconds);
  const sections = [
    {
      title: text.sections.overview,
      rows: [
        { label: f.description, value: d.description },
        { label: f.activeState, value: activeState },
        { label: f.result, value: d.result },
        { label: f.loadState, value: d.loadState },
        { label: f.bootState, value: bootState },
        { label: f.unitFile, value: d.unitFile },
        { label: f.documentation, value: joined(d.documentation) },
      ],
    },
    {
      title: text.sections.runtime,
      rows: [
        { label: f.mainPid, value: d.mainPid === null ? null : String(d.mainPid) },
        { label: f.execMainPid, value: d.execMainPid === null ? null : String(d.execMainPid) },
        { label: f.tasks, value: tasks },
        { label: f.cpuTime, value: cpuTime },
        { label: f.memory, value: d.memoryBytes === null ? null : formatBytes(d.memoryBytes) },
        {
          label: f.memoryPeak,
          value: d.memoryPeakBytes === null ? null : formatBytes(d.memoryPeakBytes),
        },
        { label: f.memoryLimit, value: memoryLimit },
        { label: f.restarts, value: d.restarts === null ? null : formatNumber(d.restarts) },
      ],
    },
    {
      title: text.sections.lifecycle,
      rows: [
        { label: f.activeSince, value: time(d.activeSince) },
        // Only says something while the service is not active.
        {
          label: f.activeExitedAt,
          value: d.activeState === 'active' ? null : time(d.activeExitedAt),
        },
        { label: f.inactiveSince, value: time(d.inactiveSince) },
      ],
    },
    {
      title: text.sections.relationships,
      rows: [
        { label: f.triggeredBy, value: joined(d.triggeredBy) },
        { label: f.triggers, value: joined(d.triggers) },
        { label: f.wants, value: joined(d.wants) },
        { label: f.requires, value: joined(d.requires) },
        { label: f.requiredBy, value: joined(d.requiredBy) },
        { label: f.conflicts, value: joined(d.conflicts) },
        { label: f.after, value: joined(d.after) },
        { label: f.before, value: joined(d.before) },
      ],
    },
  ];
  return sections
    .map((s) => ({ ...s, rows: s.rows.filter((r) => r.value !== null && r.value !== '') }))
    .filter((s) => s.rows.length > 0);
}

function DetailsView({ details }: { details: ServiceDetails }) {
  const palette = usePalette();
  return (
    <View style={styles.gap}>
      {detailSections(details).map((section) => (
        <Card key={section.title}>
          <AppText variant="headline" accessibilityRole="header" style={styles.sectionTitle}>
            {section.title}
          </AppText>
          {section.rows.map((row, i) => (
            <View
              key={row.label}
              accessible
              style={[
                styles.fact,
                i > 0 && { borderTopColor: palette.hairline, borderTopWidth: 1 },
              ]}>
              <AppText variant="caption" color="textMuted">
                {row.label}
              </AppText>
              <AppText selectable style={styles.factValue}>
                {row.value}
              </AppText>
            </View>
          ))}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.md },
  headerSpace: { marginBottom: space.md },
  sectionTitle: { marginBottom: space.xs },
  fact: { paddingVertical: space.sm, gap: 2 },
  factValue: { fontFamily: font.medium },
  note: { marginTop: space.lg, textAlign: 'center' },
  logBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  logBlock: { paddingHorizontal: space.md },
  logFirst: {
    paddingTop: space.md,
    borderTopLeftRadius: radius.card / 2,
    borderTopRightRadius: radius.card / 2,
  },
  logLast: {
    paddingBottom: space.md,
    borderBottomLeftRadius: radius.card / 2,
    borderBottomRightRadius: radius.card / 2,
  },
  mono: { fontFamily: font.mono, fontSize: 12, lineHeight: 17 },
});
