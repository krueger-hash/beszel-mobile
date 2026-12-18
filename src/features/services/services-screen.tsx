import { router, useIsFocused } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { formatBytes, formatPercent } from '@/components/format';
import { Icon } from '@/components/icon';
import { SearchField } from '@/components/search-field';
import { hub, services, type Service } from '@/hub';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { buildServiceList, stateWords, toneOf } from './model';
import { BackButton, ListSkeleton, SavedDataBanner, TitleBlock } from './screen-parts';
import { text } from './text';

/** Every systemd service of one system, failed ones first, searchable. */
export function ServicesScreen({ systemId }: { systemId: string }) {
  const active = useIsFocused();
  const list = services.useServices(systemId, active);
  const systemName = hub.useSystem(systemId, (s) => s?.name ?? null);
  const { connection } = hub.useHubStatus();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const [query, setQuery] = useState('');

  const all = list.data;
  const shown = useMemo(() => buildServiceList(all ?? [], query), [all, query]);
  const failed = (all ?? []).filter((s) => s.state === 'failed').length;
  const reload = () => {
    hub.refresh();
    void services.reload(systemId);
  };
  const fallback = () => router.replace({ pathname: '/system/[id]', params: { id: systemId } });

  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };

  const loadedHub = connection === 'live' || connection === 'polling';
  const header = (
    <View style={styles.gap}>
      <BackButton fallback={fallback} />
      <TitleBlock title={text.title} subtitle={systemName ?? undefined} />
      {all && all.length > 0 ? (
        <AppText color={failed > 0 ? 'attention' : 'textMuted'}>
          {[text.summary(all.length), failed > 0 ? text.failedCount(failed) : null]
            .filter(Boolean)
            .join(' · ')}
        </AppText>
      ) : null}
      <SavedDataBanner state={list} reason={text.staleReason} onRetry={reload} />
      {all && all.length > 0 ? (
        <SearchField value={query} onChangeText={setQuery} placeholder={text.searchPlaceholder} />
      ) : null}
    </View>
  );

  let empty;
  if (systemName === null && loadedHub) {
    empty = <EmptyState title={text.noSystemTitle} message={text.noSystemMessage} />;
  } else if (all === null) {
    empty =
      list.problem !== null && !list.loading ? (
        <ErrorState {...text.problem(list.problem)} onRetry={reload} />
      ) : (
        <ListSkeleton label={text.loading} />
      );
  } else if (all.length === 0) {
    empty = <EmptyState title={text.emptyTitle} message={text.emptyMessage} />;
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
      data={shown}
      keyExtractor={(s) => s.name}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
      ListEmptyComponent={empty}
      ListFooterComponent={
        all && all.length > 0 ? (
          <AppText variant="caption" color="textMuted" style={styles.footer}>
            {text.updatedEvery}
          </AppText>
        ) : undefined
      }
      ItemSeparatorComponent={Separator}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => <ServiceRow service={item} />}
    />
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

function ServiceRow({ service }: { service: Service }) {
  const palette = usePalette();
  const tone = toneOf(service);
  const words = stateWords(service);
  const cpu =
    service.cpuPercent !== null ? formatPercent(service.cpuPercent, { precise: true }) : null;
  const memory = service.memoryBytes !== null ? formatBytes(service.memoryBytes) : null;
  return (
    <Pressable
      onPress={() =>
        router.push({
          pathname: '/services/[systemId]/[name]',
          params: { systemId: service.systemId, name: service.name },
        })
      }
      accessibilityRole="button"
      accessibilityLabel={text.spokenRow(service.name, words, text.spokenValues(cpu, memory))}
      accessibilityHint={text.openHint}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: palette.card },
        tone === 'down' && { borderColor: palette.downOutline },
        tone === 'attention' && { borderColor: palette.attentionOutline },
        pressed && styles.pressed,
      ]}>
      <View style={styles.flex}>
        <AppText style={styles.name} numberOfLines={1}>
          {service.name}
        </AppText>
        <AppText variant="caption" color={tone === 'normal' ? 'textMuted' : tone}>
          {words}
        </AppText>
      </View>
      {cpu || memory ? (
        <View style={styles.values}>
          {cpu ? (
            <AppText variant="caption" color="textMuted">
              {text.metric.cpu} {cpu}
            </AppText>
          ) : null}
          {memory ? (
            <AppText variant="caption" color="textMuted">
              {memory}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <Icon name="chevronRight" color={palette.textMuted} size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  gap: { gap: space.md },
  headerSpace: { marginBottom: space.md },
  separator: { height: space.sm },
  row: {
    minHeight: touchTarget + space.lg,
    borderRadius: radius.card - 4,
    borderWidth: 1.5,
    borderColor: 'transparent',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  name: { fontFamily: font.semibold, fontSize: 16 },
  values: { alignItems: 'flex-end', gap: 2 },
  pressed: { opacity: 0.75 },
  footer: { marginTop: space.lg, textAlign: 'center' },
});
