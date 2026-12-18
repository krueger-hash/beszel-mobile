import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { useFloatingBarClearance } from '@/components/floating-bar';
import { SearchField } from '@/components/search-field';
import { SystemCardSkeleton } from '@/components/skeleton';
import { StatusSummary } from '@/components/status-summary';
import { hub, type ConnectionState, type HubStatus, type SystemCounts } from '@/hub';
import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { ConnectionNotice } from './connection-notice';
import { HubSwitcher } from './hub-switcher';
import { LayoutToggle } from './layout-toggle';
import { useSystemsLayout, type SystemsLayout } from './preferences';
import { RingLegend } from './ring-legend';
import { SystemCell } from './system-cell';
import { text } from './text';

/** Connection states in which the values on screen are saved data, not confirmed now. */
const SAVED_DATA_STATES: readonly ConnectionState[] = [
  'connecting',
  'unreachable',
  'signInRequired',
];

/** Gives up on the pull-to-refresh spinner if nothing changes for this long. */
const REFRESH_TIMEOUT_MS = 10_000;

export interface SystemsScreenProps {
  onOpenSystem: (id: string) => void;
  onAddHub: () => void;
  onSignInAgain: (hubId: string) => void;
}

export function filterSystemIds(
  ids: readonly string[],
  names: Readonly<Record<string, string>>,
  query: string,
): readonly string[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return ids;
  return ids.filter((id) => (names[id] ?? '').toLocaleLowerCase().includes(needle));
}

/** The systems of the active hub as ring cards or compact rows, trouble first. */
export function SystemsScreen({ onOpenSystem, onAddHub, onSignInAgain }: SystemsScreenProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useFloatingBarClearance();
  const ids = hub.useSystemIds();
  const names = hub.useSystemNames();
  const counts = hub.useSystemCounts();
  const status = hub.useHubStatus();
  // Re-renders while not live, so the data age in the notice stays current.
  hub.useDataAge();
  const activeHub = hub.useActiveHub();
  // The search belongs to one hub: switching hubs starts with an empty field.
  const [search, setSearch] = useState({ hubId: activeHub?.id ?? null, text: '' });
  const query = search.hubId === (activeHub?.id ?? null) ? search.text : '';
  const setQuery = (text: string) => setSearch({ hubId: activeHub?.id ?? null, text });
  const [layout, setLayout] = useSystemsLayout();
  const [pulled, setPulled] = useState<HubStatus | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  const compact = layout === 'list';
  const stale = SAVED_DATA_STATES.includes(status.connection);
  const data = useMemo(() => filterSystemIds(ids, names, query), [ids, names, query]);

  const renderItem = useCallback<ListRenderItem<string>>(
    ({ item }) => <SystemCell id={item} compact={compact} stale={stale} onPress={onOpenSystem} />,
    [compact, stale, onOpenSystem],
  );

  const signInAgain = useCallback(() => {
    if (activeHub) onSignInAgain(activeHub.id);
  }, [activeHub, onSignInAgain]);

  // The spinner shows until the hub's state moves on from the moment of the pull.
  const refreshing =
    pulled !== null &&
    pulled.connection === status.connection &&
    pulled.dataTime === status.dataTime;
  const onRefresh = () => {
    // Nothing to reload until the person signs in again; the notice offers that.
    if (status.connection === 'signInRequired') return;
    setPulled(status);
    hub.refresh();
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => setPulled(null), REFRESH_TIMEOUT_MS);
  };

  return (
    <FlashList
      key={layout}
      data={data}
      numColumns={compact ? 1 : 2}
      keyExtractor={keyOf}
      renderItem={renderItem}
      style={{ backgroundColor: palette.background }}
      contentContainerStyle={{
        paddingTop: insets.top + space.xl,
        paddingBottom: bottom,
        paddingHorizontal: space.lg - space.xs,
      }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          progressViewOffset={insets.top}
          tintColor={palette.textMuted}
          colors={[palette.text]}
          progressBackgroundColor={palette.card}
        />
      }
      ListHeaderComponent={
        <SystemsHeader
          counts={counts}
          status={status}
          hasData={ids.length > 0}
          query={query}
          onQuery={setQuery}
          layout={layout}
          onLayout={setLayout}
          onAddHub={onAddHub}
          onRetry={hub.refresh}
          onSignInAgain={signInAgain}
        />
      }
      ListEmptyComponent={
        <SystemsEmpty
          total={ids.length}
          status={status}
          query={query}
          onClearSearch={() => setQuery('')}
          onRetry={hub.refresh}
        />
      }
    />
  );
}

const keyOf = (id: string) => id;

interface SystemsHeaderProps {
  counts: SystemCounts;
  status: HubStatus;
  hasData: boolean;
  query: string;
  onQuery: (query: string) => void;
  layout: SystemsLayout;
  onLayout: (layout: SystemsLayout) => void;
  onAddHub: () => void;
  onRetry: () => void;
  onSignInAgain: () => void;
}

function SystemsHeader(props: SystemsHeaderProps) {
  const { counts, status, hasData } = props;
  return (
    <View style={styles.header}>
      <View>
        <HubSwitcher onAddHub={props.onAddHub} />
        <AppText variant="largeTitle" accessibilityRole="header">
          {text.title}
        </AppText>
      </View>
      {hasData ? (
        <View style={styles.summary}>
          <StatusSummary counts={{ ...counts, up: counts.up - counts.needsAttention }} />
          <RingLegend />
        </View>
      ) : null}
      <ConnectionNotice
        status={status}
        hasData={hasData}
        onRetry={props.onRetry}
        onSignInAgain={props.onSignInAgain}
      />
      {hasData ? (
        <View style={styles.tools}>
          <View style={styles.search}>
            <SearchField
              value={props.query}
              onChangeText={props.onQuery}
              placeholder={text.search}
            />
          </View>
          <LayoutToggle value={props.layout} onChange={props.onLayout} />
        </View>
      ) : null}
    </View>
  );
}

interface SystemsEmptyProps {
  total: number;
  status: HubStatus;
  query: string;
  onClearSearch: () => void;
  onRetry: () => void;
}

function SystemsEmpty({ total, status, query, onClearSearch, onRetry }: SystemsEmptyProps) {
  if (total > 0) {
    return (
      <EmptyState
        icon="search"
        title={text.empty.noResultsTitle}
        message={text.empty.noResultsMessage(query.trim())}
        action={{ label: text.empty.clearSearch, onPress: onClearSearch }}
      />
    );
  }
  switch (status.connection) {
    case 'signInRequired':
      // The notice above offers to sign in again.
      return null;
    case 'unreachable':
      return (
        <ErrorState
          title={text.empty.unreachableTitle}
          message={text.empty.unreachableMessage}
          onRetry={onRetry}
        />
      );
    case 'connecting':
    case 'reconnecting':
    case 'background':
      if (status.dataTime === null) return <LoadingSkeletons />;
      break;
    default:
      break;
  }
  return <EmptyState title={text.empty.noSystemsTitle} message={text.empty.noSystemsMessage} />;
}

function LoadingSkeletons() {
  return (
    <View style={styles.skeletons}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <SystemCardSkeleton />
          <SystemCardSkeleton />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.xs, paddingBottom: space.md, gap: space.lg },
  summary: { gap: space.md },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  search: { flex: 1 },
  skeletons: { paddingHorizontal: space.xs, gap: space.sm },
  skeletonRow: { flexDirection: 'row', gap: space.sm },
});
