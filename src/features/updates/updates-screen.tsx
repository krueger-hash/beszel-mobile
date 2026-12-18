import { router, useIsFocused } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { formatRelativeTime } from '@/components/format';
import { Icon } from '@/components/icon';
import { SearchField } from '@/components/search-field';
import {
  BackButton,
  ListSkeleton,
  SavedDataBanner,
  TitleBlock,
} from '@/features/services/screen-parts';
import { hub, updates } from '@/hub';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { buildUpdateList, type UpdateRow } from './model';
import { text } from './text';

/** One system's pending package updates: security ones first, with old and new versions. */
export function UpdatesScreen({ systemId }: { systemId: string }) {
  const active = useIsFocused();
  const state = updates.useUpdates(systemId, active);
  const systemName = hub.useSystem(systemId, (s) => s?.name ?? null);
  // Some package managers (zypper) count security updates without marking packages.
  const countedSecurity = hub.useSystem(systemId, (s) => s?.packageUpdates?.security ?? null);
  const { connection } = hub.useHubStatus();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const [query, setQuery] = useState('');

  const data = state.data;
  const packages = data?.packages;
  const rows = useMemo(() => buildUpdateList(packages ?? [], query), [packages, query]);
  const securityCount = (packages ?? []).filter((p) => p.security).length;
  const reload = () => {
    hub.refresh();
    void updates.reload(systemId);
  };
  const fallback = () => router.replace({ pathname: '/system/[id]', params: { id: systemId } });

  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };
  const loadedHub = connection === 'live' || connection === 'polling';
  const total = packages?.length ?? 0;

  const summary = data
    ? [
        data.manager,
        text.summary(total),
        data.securityKnown
          ? text.securityCount(securityCount)
          : countedSecurity !== null
            ? text.securityCount(countedSecurity)
            : null,
        data.checkedAt !== null ? text.checked(formatRelativeTime(data.checkedAt)) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  const header = (
    <View style={styles.gap}>
      <BackButton fallback={fallback} />
      <TitleBlock title={text.title} subtitle={systemName ?? undefined} />
      {summary ? <AppText color="textMuted">{summary}</AppText> : null}
      {data && !data.securityKnown && total > 0 ? (
        <AppText variant="caption" color="textMuted">
          {countedSecurity !== null && countedSecurity > 0
            ? text.securityNotMarked
            : text.securityUnknown}
        </AppText>
      ) : null}
      <SavedDataBanner state={state} reason={text.staleReason} onRetry={reload} />
      {total > 0 ? (
        <SearchField value={query} onChangeText={setQuery} placeholder={text.searchPlaceholder} />
      ) : null}
    </View>
  );

  let empty;
  if (systemName === null && loadedHub) {
    empty = <EmptyState title={text.noSystemTitle} message={text.noSystemMessage} />;
  } else if (!data) {
    empty =
      state.problem !== null && !state.loading ? (
        <ErrorState {...text.problem(state.problem)} onRetry={reload} />
      ) : (
        <ListSkeleton label={text.loading} />
      );
  } else if (total === 0) {
    empty = <EmptyState icon="check" title={text.upToDateTitle} message={text.upToDateMessage} />;
  } else {
    empty = (
      <EmptyState
        icon="search"
        title={text.noMatchTitle}
        message={text.noMatchMessage(query)}
        action={{ label: text.clearSearch, onPress: () => setQuery('') }}
      />
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: palette.background }}
      contentContainerStyle={padding}
      data={rows}
      keyExtractor={(p) => p.name}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
      ListEmptyComponent={empty}
      ItemSeparatorComponent={Separator}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={15}
      renderItem={({ item }) => <UpdateItem pkg={item} />}
    />
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

function UpdateItem({ pkg }: { pkg: UpdateRow }) {
  const palette = usePalette();
  const current = pkg.currentVersion ?? text.unknownVersion;
  const change = text.change[pkg.change];
  return (
    <View
      accessible
      accessibilityLabel={text.spokenRow({
        name: pkg.name,
        security: pkg.security,
        current,
        next: pkg.newVersion,
        change,
      })}
      style={[styles.row, { backgroundColor: palette.card }]}>
      <View style={styles.titleLine}>
        <AppText style={styles.name} numberOfLines={1}>
          {pkg.name}
        </AppText>
        {change ? (
          <View style={[styles.badge, { backgroundColor: palette.raised }]}>
            <AppText variant="caption">{change}</AppText>
          </View>
        ) : null}
      </View>
      {pkg.security ? (
        <View style={styles.security}>
          <Icon name="warning" color={palette.attention} size={16} />
          <AppText variant="caption" color="attention" style={styles.securityText}>
            {text.security}
          </AppText>
        </View>
      ) : null}
      <View style={styles.versions}>
        <Version label={text.current} value={current} />
        <Version label={text.next} value={pkg.newVersion} />
      </View>
    </View>
  );
}

function Version({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.version}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <AppText selectable style={styles.mono}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space.md },
  headerSpace: { marginBottom: space.md },
  separator: { height: space.sm },
  row: {
    minHeight: touchTarget,
    borderRadius: radius.card - 4,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: space.xs,
  },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1, fontFamily: font.semibold, fontSize: 16 },
  badge: { borderRadius: radius.control, paddingHorizontal: space.sm, paddingVertical: 2 },
  security: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  securityText: { fontFamily: font.medium },
  versions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  version: { flexShrink: 1, minWidth: 120, gap: 2 },
  mono: { fontFamily: font.mono, fontSize: 13 },
});
