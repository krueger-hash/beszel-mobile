import { FlashList } from '@shopify/flash-list';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { useFloatingBarClearance } from '@/components/floating-bar';
import { SearchField } from '@/components/search-field';
import { SegmentedControl } from '@/components/segmented-control';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { containers, hub, type ConnectionState } from '@/hub';
import { font, space, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { ContainerRow } from './container-row';
import { buildList, hasStacks, type GroupKey, type ListItem, type SortKey } from './model';
import { RECENT_MS, staleReason, useNow } from './stale';
import { text } from './text';
import { useViewOptions } from './view-options';

const sortKeys: SortKey[] = ['name', 'cpu', 'memory', 'network'];

/** The Containers tab: every container of the active hub, searchable, sortable and grouped. */
export function ContainersScreen() {
  // Tabs stay mounted after you leave them: stay live only while this one is shown.
  containers.useLive(useIsFocused());
  const all = containers.useAll();
  const status = containers.useStatus();
  const { connection } = hub.useHubStatus();
  const activeHub = hub.useActiveHub();
  const names = hub.useSystemNames();
  const { query, sort, group, setQuery, setSort, setGroup } = useViewOptions();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useFloatingBarClearance();
  const now = useNow();

  const list = useMemo(() => Object.values(all), [all]);
  const stacks = hasStacks(list);
  const shownGroup: GroupKey = group === 'stack' && !stacks ? 'none' : group;
  const built = useMemo(
    () => buildList(list, names, { query, sort, group: shownGroup }),
    [list, names, query, sort, shownGroup],
  );
  const systemCount = new Set(list.map((c) => c.systemId)).size;
  const unhealthy = list.filter((c) => c.health === 'unhealthy').length;

  const reachable = connection === 'live' || connection === 'polling';
  const fresh = status.loaded && reachable;
  const showBanner =
    !fresh && status.dataTime !== null && (!reachable || now - status.dataTime > RECENT_MS);
  const stale = !fresh && list.length > 0;

  const retry = useCallback(() => {
    hub.refresh();
    void containers.refresh();
  }, []);
  const open = useCallback((id: string) => {
    router.push({ pathname: '/container/[id]', params: { id } });
  }, []);

  const groupSegments = [
    { value: 'none' as const, label: text.group.none, accessibilityLabel: text.groupSpoken.none },
    {
      value: 'system' as const,
      label: text.group.system,
      accessibilityLabel: text.groupSpoken.system,
    },
    ...(stacks
      ? [
          {
            value: 'stack' as const,
            label: text.group.stack,
            accessibilityLabel: text.groupSpoken.stack,
          },
        ]
      : []),
  ];

  const header = (
    <View style={styles.header}>
      <AppText variant="largeTitle" accessibilityRole="header">
        {text.title}
      </AppText>
      {list.length > 0 ? (
        <AppText color="textMuted">
          {text.summary(list.length, systemCount)}
          {unhealthy > 0 ? (
            <AppText color="down" style={styles.strong}>
              {`, ${text.unhealthyCount(unhealthy)}`}
            </AppText>
          ) : null}
        </AppText>
      ) : null}
      {status.savedTotal !== null && !status.loaded ? (
        <AppText variant="caption" color="textMuted">
          {text.savedPartial(list.length, status.savedTotal)}
        </AppText>
      ) : null}
      {showBanner ? (
        <StaleBanner
          savedAt={status.dataTime!}
          now={now}
          reason={staleReason(connection)}
          onRetry={connection === 'signInRequired' ? undefined : retry}
        />
      ) : null}
      {list.length > 0 ? (
        <>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder={stacks ? text.searchPlaceholderStacks : text.searchPlaceholder}
          />
          <SegmentedControl
            segments={sortKeys.map((key) => ({
              value: key,
              label: text.sort[key],
              accessibilityLabel: text.sortSpoken[key],
            }))}
            value={sort}
            onChange={setSort}
          />
          <SegmentedControl segments={groupSegments} value={shownGroup} onChange={setGroup} />
          <Legend />
        </>
      ) : null}
    </View>
  );

  const padding = {
    paddingTop: insets.top + space.xl,
    paddingBottom: bottom,
    paddingHorizontal: space.lg,
  };

  if (list.length === 0) {
    return (
      <View style={[styles.flex, padding, styles.header, { backgroundColor: palette.background }]}>
        {header}
        <NoContainers
          hasHub={activeHub !== null}
          loaded={status.loaded}
          connection={connection}
          failed={status.problem !== null && status.problem !== 'cancelled'}
          onRetry={retry}
        />
      </View>
    );
  }

  return (
    <FlashList
      data={built.items}
      keyExtractor={(item) => item.key}
      getItemType={(item) => item.kind}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <EmptyState
          icon="search"
          title={text.noMatchTitle}
          message={text.noMatchMessage(query.trim())}
          action={{ label: text.clearSearch, onPress: () => setQuery('') }}
        />
      }
      style={{ backgroundColor: palette.background }}
      contentContainerStyle={padding}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      renderItem={({ item }: { item: ListItem }) =>
        item.kind === 'group' ? (
          <GroupHeader title={item.title} count={item.count} unhealthy={item.unhealthy} />
        ) : (
          <View style={styles.cell}>
            <ContainerRow
              id={item.id}
              hideSystem={shownGroup === 'system'}
              stale={stale}
              onPress={open}
            />
          </View>
        )
      }
    />
  );
}

function NoContainers({
  hasHub,
  loaded,
  connection,
  failed,
  onRetry,
}: {
  hasHub: boolean;
  loaded: boolean;
  connection: ConnectionState;
  failed: boolean;
  onRetry: () => void;
}) {
  if (!hasHub) {
    return <EmptyState icon="containers" title={text.noHubTitle} message={text.noHubMessage} />;
  }
  if (loaded) {
    return <EmptyState icon="containers" title={text.emptyTitle} message={text.emptyMessage} />;
  }
  if (connection === 'signInRequired') {
    return <ErrorState title={text.signInTitle} message={text.signInMessage} />;
  }
  if (connection === 'unreachable') {
    return (
      <ErrorState
        title={text.unreachableTitle}
        message={text.unreachableMessage}
        onRetry={onRetry}
      />
    );
  }
  if (failed) {
    return (
      <ErrorState title={text.loadFailedTitle} message={text.loadFailedMessage} onRetry={onRetry} />
    );
  }
  return (
    <View
      style={styles.loading}
      accessible
      accessibilityLabel={text.loading}
      accessibilityRole="progressbar">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} height={88} borderRadius={20} />
      ))}
    </View>
  );
}

function GroupHeader({
  title,
  count,
  unhealthy,
}: {
  title: string;
  count: number;
  unhealthy: number;
}) {
  return (
    <View
      style={styles.group}
      accessible
      accessibilityRole="header"
      accessibilityLabel={[
        title,
        text.groupCount(count),
        unhealthy > 0 ? text.unhealthyCount(unhealthy) : null,
      ]
        .filter(Boolean)
        .join(', ')}>
      <AppText variant="headline" style={styles.groupTitle}>
        {title}
      </AppText>
      <AppText variant="caption" color="textMuted">
        {text.groupCount(count)}
        {unhealthy > 0 ? (
          <AppText variant="caption" color="down">{`, ${text.unhealthyCount(unhealthy)}`}</AppText>
        ) : null}
      </AppText>
    </View>
  );
}

const legend: { key: keyof typeof text.metric; color: keyof Palette }[] = [
  { key: 'cpu', color: 'cpu' },
  { key: 'memory', color: 'memory' },
  { key: 'network', color: 'disk' },
];

/** Names the colours of the values in each row. */
function Legend() {
  const palette = usePalette();
  return (
    <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no">
      {legend.map(({ key, color }) => (
        <View key={key} style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: palette[color] }]} />
          <AppText variant="caption" color="textMuted">
            {text.metric[key]}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { gap: space.md, marginBottom: space.md },
  strong: { fontFamily: font.semibold },
  cell: { paddingBottom: space.sm },
  group: { paddingTop: space.md, paddingBottom: space.sm, gap: 2 },
  groupTitle: { fontSize: 17 },
  loading: { gap: space.sm },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
