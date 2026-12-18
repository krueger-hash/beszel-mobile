import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Icon } from '@/components/icon';
import { SegmentedControl } from '@/components/segmented-control';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { containers, hub, type Container, type ContainerDetailProblem } from '@/hub';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { ContainerCharts } from './container-charts';
import { ContainerInfoView } from './container-info';
import { staleReason, useNow } from './stale';
import { toLogBlocks, type LogBlock } from './logs';
import { statusWords, toneOf } from './model';
import { text } from './text';
import { useDetail } from './use-detail';

type Tab = 'charts' | 'info' | 'logs';
const tabs: Tab[] = ['charts', 'info', 'logs'];

type Item = { kind: 'body'; key: string } | { kind: 'log'; key: string; block: LogBlock };

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/containers'));

/** One container: status, health, facts, charts, info and logs. */
export function ContainerDetail({ id }: { id: string }) {
  // Stays mounted under screens opened from here: live only while shown.
  containers.useLive(useIsFocused());
  const live = containers.useContainer(id);
  const status = containers.useStatus();
  const { connection } = hub.useHubStatus();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const now = useNow();
  const [tab, setTab] = useState<Tab>('charts');
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(new Set(['charts']));
  const listRef = useRef<FlatList<Item>>(null);

  // Keep showing a container that disappeared, marked as gone.
  const [last, setLast] = useState<Container | undefined>(live);
  if (live && live !== last) setLast(live);
  const container = live ?? last;
  const gone = !live && last !== undefined;

  const ref = container
    ? { id: container.id, systemId: container.systemId, name: container.name }
    : null;
  const info = useDetail(ref && visited.has('info') ? ref.id : null, () =>
    containers.fetchInfo(ref!),
  );
  const logs = useDetail(ref && visited.has('logs') ? ref.id : null, () =>
    containers.fetchLogs(ref!),
  );
  const logData = logs.phase === 'ready' ? logs.data.text : null;
  const { blocks, lines } = useMemo(() => toLogBlocks(logData ?? ''), [logData]);

  const jumpToEnd = () => listRef.current?.scrollToEnd({ animated: false });
  useEffect(() => {
    if (tab !== 'logs' || logData === null) return;
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 50);
    return () => clearTimeout(timer);
  }, [logData, tab]);

  const chooseTab = (next: Tab) => {
    setTab(next);
    setVisited((v) => (v.has(next) ? v : new Set([...v, next])));
  };

  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };
  const background = { backgroundColor: palette.background };

  if (!container) {
    return (
      <View style={[styles.flex, padding, background, styles.gap]}>
        <BackButton />
        {status.loaded ? (
          <EmptyState
            icon="containers"
            title={text.goneTitle}
            message={text.goneMessage}
            action={{ label: text.backToList, onPress: goBack }}
          />
        ) : connection === 'unreachable' ? (
          <ErrorState
            title={text.unreachableTitle}
            message={text.unreachableMessage}
            onRetry={() => {
              hub.refresh();
              void containers.refresh();
            }}
          />
        ) : (
          <View accessible accessibilityLabel={text.detailLoading} style={styles.gap}>
            <Skeleton height={28} width="60%" />
            <Skeleton height={16} width="40%" />
            <Skeleton height={140} borderRadius={radius.card} />
          </View>
        )}
      </View>
    );
  }

  const fresh = status.loaded && (connection === 'live' || connection === 'polling');
  const header = (
    <View style={styles.gap}>
      <BackButton />
      <Facts container={container} />
      {gone ? (
        <Card tone="attention">
          <AppText color="attention">{text.goneBanner}</AppText>
        </Card>
      ) : !fresh && status.dataTime !== null && connection !== 'live' ? (
        <StaleBanner savedAt={status.dataTime} now={now} reason={staleReason(connection)} />
      ) : null}
      <SegmentedControl
        segments={tabs.map((t) => ({
          value: t,
          label: text.detailTabs[t],
          accessibilityLabel: text.detailTabsSpoken[t],
        }))}
        value={tab}
        onChange={chooseTab}
      />
      {tab === 'logs' && logs.phase === 'ready' ? (
        <View style={styles.logBar}>
          <AppText variant="caption" color="textMuted" style={styles.flex}>
            {text.logs.lines(lines)}
          </AppText>
          <Button
            label={logs.refreshing ? text.logs.refreshing : text.logs.refresh}
            onPress={logs.reload}
            disabled={logs.refreshing}
          />
          <Button label={text.logs.jumpToEnd} onPress={jumpToEnd} />
        </View>
      ) : null}
      {tab === 'logs' && logs.phase === 'ready' && logs.failed ? (
        <AppText variant="caption" color="attention" accessibilityRole="alert">
          {text.logs.refreshFailed(text.detailProblem(logs.failed).title)}
        </AppText>
      ) : null}
      {tab === 'logs' && logs.phase === 'ready' && logs.data.olderOmitted ? (
        <AppText variant="caption" color="textMuted">
          {text.logs.olderOmitted}
        </AppText>
      ) : null}
    </View>
  );

  let items: Item[];
  if (tab === 'logs' && logs.phase === 'ready' && blocks.length > 0) {
    items = blocks.map((block) => ({ kind: 'log', key: block.key, block }));
  } else {
    items = [{ kind: 'body', key: tab }];
  }

  const body = () => {
    if (tab === 'charts') return <ContainerCharts container={container} />;
    const state = tab === 'info' ? info : logs;
    if (state.phase === 'loading') {
      return (
        <View accessible accessibilityLabel={text.detailLoading} style={styles.gap}>
          <Skeleton height={18} width="50%" />
          <Skeleton height={120} borderRadius={radius.card} />
        </View>
      );
    }
    if (state.phase === 'failed') return <Problem problem={state.problem} onRetry={state.reload} />;
    if (tab === 'info' && info.phase === 'ready') return <ContainerInfoView info={info.data} />;
    return <EmptyState icon="containers" title={text.logs.empty} />;
  };

  return (
    <FlatList
      ref={listRef}
      style={background}
      data={items}
      keyExtractor={(item) => item.key}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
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

function BackButton() {
  const palette = usePalette();
  return (
    <Pressable
      onPress={goBack}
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

function Facts({ container }: { container: Container }) {
  const palette = usePalette();
  const system = hub.useSystem(container.systemId, (s) =>
    s ? { name: s.name, status: s.status } : null,
  );
  const tone = toneOf(container);
  const systemNote =
    system && system.status !== 'up' ? text.systemNotUp[system.status](system.name) : null;
  return (
    <View style={styles.gap}>
      <View>
        <AppText variant="title" accessibilityRole="header" selectable>
          {container.name}
        </AppText>
        <AppText color={tone === 'normal' ? 'textMuted' : tone}>{statusWords(container)}</AppText>
        {systemNote ? <AppText color="attention">{systemNote}</AppText> : null}
        {container.updateAvailable ? (
          <AppText color="textMuted">{text.updateAvailable}</AppText>
        ) : null}
      </View>
      <Card style={styles.facts}>
        <Pressable
          onPress={() =>
            router.push({ pathname: '/system/[id]', params: { id: container.systemId } })
          }
          accessibilityRole="link"
          accessibilityLabel={`${text.facts.system}: ${system?.name ?? text.unknownSystem}`}
          accessibilityHint={text.openSystemHint}
          style={({ pressed }) => [styles.fact, styles.factLink, pressed && styles.pressed]}>
          <View style={styles.flex}>
            <AppText variant="caption" color="textMuted">
              {text.facts.system}
            </AppText>
            <AppText style={styles.factValue}>{system?.name ?? text.unknownSystem}</AppText>
          </View>
          <Icon name="chevronRight" color={palette.textMuted} size={18} />
        </Pressable>
        <Fact label={text.facts.image} value={container.image} />
        {container.ports ? <Fact label={text.facts.ports} value={container.ports} /> : null}
        {container.stack ? <Fact label={text.facts.stack} value={container.stack} /> : null}
        <Fact label={text.facts.id} value={container.id} />
      </Card>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <AppText selectable style={styles.factValue}>
        {value}
      </AppText>
    </View>
  );
}

function Problem({ problem, onRetry }: { problem: ContainerDetailProblem; onRetry: () => void }) {
  const { title, message } = text.detailProblem(problem);
  if (problem === 'detailsUnavailable') {
    return <EmptyState icon="containers" title={title} message={message} />;
  }
  return <ErrorState title={title} message={message} onRetry={onRetry} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.md },
  headerSpace: { marginBottom: space.md },
  back: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  facts: { gap: space.xs },
  fact: { paddingVertical: space.xs, gap: 2 },
  factLink: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center' },
  factValue: { fontFamily: font.medium },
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
