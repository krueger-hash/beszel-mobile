import { FlashList } from '@shopify/flash-list';
import { useEffect, useState, type PropsWithChildren, type ReactElement } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { space } from '@/theme/tokens';
import { ColorSchemeOverride, usePalette, type ColorScheme } from '@/theme/use-palette';

import { AlertCard } from '../alert-card';
import { AppText } from '../app-text';
import { Button } from '../button';
import { BarChart, LineChart } from '../chart/chart';
import { ChartScrubGroup } from '../chart/scrub';
import { EmptyState } from '../empty-state';
import { ErrorState } from '../error-state';
import {
  formatBytes,
  formatBytesOf,
  formatBytesTick,
  formatEventTime,
  formatPercent,
  formatPercentTick,
  formatRate,
  formatRateTick,
  formatTemperature,
} from '../format';
import { ListRow } from '../list-row';
import { MetricCard } from '../metric-card';
import { Rings, type RingValues } from '../rings/rings';
import { SearchField } from '../search-field';
import { SegmentedControl } from '../segmented-control';
import { ChartSkeleton, Skeleton, SystemCardSkeleton } from '../skeleton';
import { StaleBanner } from '../stale-banner';
import { StatusSummary } from '../status-summary';
import { SystemCard } from '../system-card';
import { SystemRow } from '../system-row';
import type { SystemSummaryProps } from '../system-summary';
import { TimeRangePicker } from '../time-range-picker';
import type { TimeRange } from '../time-range';
import { Toggle } from '../toggle';
import { liveSystems, sampleSeries, sampleSystems, seeded } from './sample-data';

type SchemeChoice = 'phone' | ColorScheme;
type Mode = 'components' | 'cards' | 'rows';

/**
 * Every shared component in every state, for checking the look in both themes. Development
 * builds only: the route that shows it redirects away in release builds.
 */
export function Gallery() {
  const [scheme, setScheme] = useState<SchemeChoice>('phone');
  const [mode, setMode] = useState<Mode>('components');
  return (
    <ColorSchemeOverride value={scheme === 'phone' ? null : scheme}>
      <GalleryBody scheme={scheme} setScheme={setScheme} mode={mode} setMode={setMode} />
    </ColorSchemeOverride>
  );
}

function GalleryBody({
  scheme,
  setScheme,
  mode,
  setMode,
}: {
  scheme: SchemeChoice;
  setScheme: (s: SchemeChoice) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const header = (
    <View style={styles.header}>
      <AppText variant="largeTitle" accessibilityRole="header">
        Components
      </AppText>
      <SegmentedControl
        segments={[
          { value: 'phone', label: 'Phone' },
          { value: 'dark', label: 'Dark' },
          { value: 'light', label: 'Light' },
        ]}
        value={scheme}
        onChange={setScheme}
      />
      <SegmentedControl
        segments={[
          { value: 'components', label: 'All' },
          { value: 'cards', label: '100 cards' },
          { value: 'rows', label: '100 rows' },
        ]}
        value={mode}
        onChange={setMode}
      />
    </View>
  );
  const padding = { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl };
  if (mode !== 'components') {
    return (
      <View style={[styles.flex, { backgroundColor: palette.background }]}>
        <LiveList compact={mode === 'rows'} header={header} padding={padding} />
      </View>
    );
  }
  return (
    <ScrollView
      style={{ backgroundColor: palette.background }}
      contentContainerStyle={[styles.content, padding]}>
      {header}
      <AllComponents />
    </ScrollView>
  );
}

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <AppText variant="title" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Label({ children }: PropsWithChildren) {
  return (
    <AppText variant="caption" color="textMuted">
      {children}
    </AppText>
  );
}

const ringExamples: { label: string; values: RingValues | null }[] = [
  { label: '47, 72, 58', values: { cpu: 47, memory: 72, disk: 58 } },
  { label: '0, 1, 2', values: { cpu: 0, memory: 1, disk: 2 } },
  { label: '91, 99, 100', values: { cpu: 91, memory: 99, disk: 100 } },
  { label: 'Unknown memory', values: { cpu: 12, memory: null, disk: 80 } },
  { label: 'Empty', values: null },
];

function randomValues(seed: number): RingValues {
  const random = seeded(seed);
  return {
    cpu: Math.round(random() * 100),
    memory: Math.round(random() * 100),
    disk: Math.round(random() * 100),
  };
}

function AllComponents() {
  const [seed, setSeed] = useState(1);
  const [range, setRange] = useState<TimeRange>('1h');
  const [toggle, setToggle] = useState(true);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());
  const colors = usePalette();
  const data = sampleSeries(range, now);
  const animated = randomValues(seed);
  return (
    <>
      <Section title="Status summary">
        <StatusSummary counts={{ down: 1, needsAttention: 1, up: 5, paused: 1 }} />
        <StatusSummary counts={{ down: 0, needsAttention: 2, up: 12, paused: 0, pending: 1 }} />
        <StatusSummary counts={{ down: 0, needsAttention: 0, up: 0, paused: 0 }} />
      </Section>

      <Section title="Rings">
        <View style={styles.rowWrap}>
          <Rings size={180} values={animated} />
          <View style={styles.ringSide}>
            <Rings size={86} values={animated} />
            <Rings size={36} values={animated} />
            <Button label="New values" onPress={() => setSeed((s) => s + 1)} />
          </View>
        </View>
        <Label>Animates on the UI thread; jumps under reduced motion.</Label>
        <View style={styles.rowWrap}>
          {ringExamples.map((example) => (
            <View key={example.label} style={styles.ringExample}>
              <Rings size={86} values={example.values} />
              <Rings size={36} values={example.values} />
              <Label>{example.label}</Label>
            </View>
          ))}
        </View>
      </Section>

      <Section title="System cards">
        <SystemGrid systems={sampleSystems} />
        <View style={styles.grid}>
          <SystemCardSkeleton />
          <SystemCardSkeleton />
        </View>
      </Section>

      <Section title="System rows">
        {sampleSystems.map((system) => (
          <SystemRow key={system.id} {...system} onPress={noop} />
        ))}
      </Section>

      <Section title="Time range and segments">
        <TimeRangePicker value={range} onChange={setRange} />
        <TimeRangePicker
          value={range}
          onChange={setRange}
          ranges={['1h', '12h', '24h', '1w', '30d']}
        />
      </Section>

      <Section title="Charts">
        <Label>Scrub any chart with a finger: all charts in the group follow.</Label>
        <ChartScrubGroup end={now}>
          <MetricCard title="CPU" titleColor="cpu" value={formatPercent(data.cpu.at(-1) ?? 0)}>
            <BarChart
              title="CPU"
              range={range}
              times={data.times}
              series={[{ label: 'CPU', color: colors.cpu, values: data.cpu }]}
              formatValue={(v) => formatPercent(v)}
              showYAxis={false}
              height={110}
            />
          </MetricCard>
          <ThemedCharts range={range} data={data} />
        </ChartScrubGroup>
        <ChartSkeleton height={120} />
      </Section>

      <Section title="Alerts">
        <AlertCard
          systemName="pi-garage"
          title="Connection lost"
          detail="Down for 12 min"
          time="09:48"
          tone="down"
          onPress={noop}
        />
        <AlertCard
          systemName="nas-01"
          title="Disk at 91%"
          detail="Above 90% for 10 min"
          time="09:31"
          tone="attention"
        />
      </Section>

      <Section title="Rows and controls">
        <SearchField value={query} onChangeText={setQuery} placeholder="Search systems" />
        <ListRow
          title="CPU reached 88%"
          subtitle="db-primary. Resolved after 6 min"
          detail={formatEventTime(now - 3 * 3600_000, now)}
        />
        <ListRow
          title="Connection lost"
          subtitle="web-fra-1. Resolved after 2 min"
          detail={formatEventTime(now - 26 * 3600_000, now)}
          onPress={noop}
        />
        <ListRow
          title="Quiet hours"
          subtitle="Every day, 23:00 to 07:00"
          trailing={<Toggle value={toggle} onChange={setToggle} accessibilityLabel="Quiet hours" />}
        />
        <ListRow
          title="Disabled toggle"
          trailing={<Toggle value={false} onChange={noop} accessibilityLabel="Disabled" disabled />}
        />
      </Section>

      <Section title="States">
        <StaleBanner savedAt={now - 14 * 60_000} now={now} onRetry={noop} />
        <StaleBanner savedAt={now - 3 * 86400_000} now={now} reason="You are offline." />
        <View style={[styles.stateBox, { backgroundColor: colors.card }]}>
          <EmptyState
            title="No systems yet"
            message="Add a system in your hub's web dashboard and it shows up here."
          />
        </View>
        <View style={[styles.stateBox, { backgroundColor: colors.card }]}>
          <EmptyState
            icon="search"
            title="No matches"
            message="No system name contains “xyz”."
            action={{ label: 'Clear search', onPress: noop }}
          />
        </View>
        <View style={[styles.stateBox, { backgroundColor: colors.card }]}>
          <ErrorState
            title="Can't reach this hub"
            message="Check the address or your connection."
            onRetry={noop}
          />
        </View>
        <Skeleton height={16} width="60%" />
        <Skeleton height={44} borderRadius={22} />
      </Section>
    </>
  );
}

function ThemedCharts({
  range,
  data,
}: {
  range: TimeRange;
  data: ReturnType<typeof sampleSeries>;
}) {
  const colors = usePalette();
  const total = 64 * 1024 ** 3;
  return (
    <>
      <MetricCard
        title="Memory"
        titleColor="memory"
        value={formatBytesOf(((data.memory.at(-1) ?? 0) / 100) * total, total)}>
        <LineChart
          title="Memory"
          range={range}
          times={data.times}
          series={[{ label: 'Memory', color: colors.memory, values: data.memory }]}
          formatValue={(v) => formatPercent(v)}
          yMin={0}
          yMax={100}
          area
          height={120}
        />
      </MetricCard>
      <MetricCard title="Network" titleColor="disk" value={formatRate(data.received.at(-1) ?? 0)}>
        <LineChart
          title="Network"
          range={range}
          times={data.times}
          series={[
            { label: 'Received', color: colors.disk, values: data.received },
            { label: 'Sent', color: colors.cpu, values: data.sent },
          ]}
          formatValue={(v) => formatRate(v)}
          formatTick={formatRateTick}
          binary
          area
        />
      </MetricCard>
      <MetricCard
        title="Disk I/O, stacked"
        titleColor="text"
        value={formatRate((data.diskRead.at(-1) ?? 0) + (data.diskWrite.at(-1) ?? 0))}>
        <LineChart
          title="Disk I/O"
          range={range}
          times={data.times}
          series={[
            { label: 'Read', color: colors.disk, values: data.diskRead },
            { label: 'Write', color: colors.memory, values: data.diskWrite },
          ]}
          formatValue={(v) => formatRate(v)}
          formatTick={formatRateTick}
          binary
          stacked
        />
      </MetricCard>
      <MetricCard
        title="CPU with gaps"
        titleColor="cpu"
        value={formatPercent(data.cpu.at(-1) ?? 0)}>
        <LineChart
          title="CPU"
          range={range}
          times={data.times}
          series={[{ label: 'CPU', color: colors.cpu, values: data.cpuWithGaps }]}
          formatValue={(v) => formatPercent(v)}
          area
        />
      </MetricCard>
      <MetricCard title="Bars with gaps" titleColor="cpu" value={null}>
        <BarChart
          title="CPU"
          range={range}
          times={data.times}
          series={[{ label: 'CPU', color: colors.cpu, values: data.cpuWithGaps }]}
          formatValue={(v) => formatPercent(v)}
          height={120}
        />
      </MetricCard>
      <MetricCard
        title="Idle CPU"
        titleColor="cpu"
        value={formatPercent(data.idleCpu.at(-1) ?? 0, { precise: true })}>
        <LineChart
          title="Idle CPU"
          range={range}
          times={data.times}
          series={[{ label: 'CPU', color: colors.cpu, values: data.idleCpu }]}
          formatValue={(v) => formatPercent(v, { precise: true })}
          formatTick={formatPercentTick}
          height={120}
        />
      </MetricCard>
      <MetricCard
        title="Temperature, fitted"
        titleColor="text"
        value={formatTemperature(data.temperature.at(-1) ?? 0)}>
        <LineChart
          title="Temperature"
          range={range}
          times={data.times}
          series={[{ label: 'CPU', color: colors.cpu, values: data.temperature }]}
          formatValue={(v) => formatTemperature(v)}
          yFit
          height={120}
        />
      </MetricCard>
      <MetricCard title="20 containers" titleColor="text" value={null}>
        <LineChart
          title="Container memory"
          range={range}
          times={data.times}
          series={data.containers.map((values, i) => ({
            label: `app-${i + 1}`,
            color: [colors.cpu, colors.memory, colors.disk][i % 3]!,
            values,
          }))}
          formatValue={(v) => formatBytes(v)}
          formatTick={formatBytesTick}
          binary
        />
      </MetricCard>
      <MetricCard title="No data" titleColor="textMuted" value={null}>
        <LineChart
          title="GPU"
          range={range}
          times={[]}
          series={[{ label: 'GPU', color: colors.cpu, values: [] }]}
          formatValue={(v) => formatPercent(v)}
          height={100}
        />
      </MetricCard>
    </>
  );
}

function SystemGrid({ systems }: { systems: SystemSummaryProps[] }) {
  const pairs: SystemSummaryProps[][] = [];
  for (let i = 0; i < systems.length; i += 2) pairs.push(systems.slice(i, i + 2));
  return (
    <>
      {pairs.map((pair) => (
        <View key={pair[0]!.id} style={styles.grid}>
          {pair.map((system) => (
            <SystemCard key={system.id} {...system} onPress={noop} />
          ))}
          {pair.length === 1 && <View style={styles.flex} />}
        </View>
      ))}
    </>
  );
}

const noop = () => {};

/** 100 systems updating every second, to check scrolling and memoisation. */
function LiveList({
  compact,
  header,
  padding,
}: {
  compact: boolean;
  header: ReactElement;
  padding: { paddingTop: number; paddingBottom: number };
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const systems = liveSystems(100, tick);
  return (
    <FlashList
      key={compact ? 'rows' : 'cards'}
      data={systems}
      numColumns={compact ? 1 : 2}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={<View style={styles.listHeader}>{header}</View>}
      contentContainerStyle={{ ...padding, paddingHorizontal: space.lg - space.xs }}
      renderItem={({ item }) => (
        <View style={styles.cell}>
          {compact ? (
            <SystemRow {...item} onPress={noop} />
          ) : (
            <SystemCard {...item} onPress={noop} />
          )}
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, gap: space.xl },
  header: { gap: space.md },
  listHeader: { paddingHorizontal: space.xs, marginBottom: space.lg },
  section: { gap: space.md },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, alignItems: 'center' },
  ringSide: { gap: space.md, alignItems: 'flex-start' },
  ringExample: { alignItems: 'center', gap: space.xs, width: 96 },
  grid: { flexDirection: 'row', gap: space.md },
  cell: { padding: space.xs },
  stateBox: { borderRadius: 24 },
});
