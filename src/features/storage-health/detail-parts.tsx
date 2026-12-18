/** Pieces shared by the disk and storage pool screens. */
import { router, useNavigation } from 'expo-router';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Icon } from '@/components/icon';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { hub, type ConnectionState, type SystemStorage } from '@/hub';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { text } from './text';

/** Back to where the screen was opened from, or to its system after a deep link. */
export function goBackTo(systemId: string) {
  if (router.canGoBack()) router.back();
  else router.replace({ pathname: '/system/[id]', params: { id: systemId } });
}

/** Re-renders every `ms`, for ages such as "Saved data from 3 min ago". */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** States in which nothing can load for now. */
const offline: readonly ConnectionState[] = ['unreachable', 'signInRequired', 'background', 'none'];

export function BackButton({ systemId }: { systemId: string }) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={() => goBackTo(systemId)}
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

/** Says the data is saved and how old, unless the hub confirmed it in this session. */
export function Staleness({ storage }: { storage: SystemStorage }) {
  const { connection } = hub.useHubStatus();
  const now = useNow();
  const fresh = storage.status === 'ready' && (connection === 'live' || connection === 'polling');
  if (fresh || storage.confirmedAt === null) return null;
  return (
    <StaleBanner
      savedAt={storage.confirmedAt}
      now={now}
      reason={text.staleReason(connection)}
      onRetry={() => hub.refresh()}
    />
  );
}

/** What a screen shows when its disk or pool is not in the data. */
export function Missing({
  storage,
  systemId,
  goneTitle,
  goneMessage,
}: {
  storage: SystemStorage;
  systemId: string;
  goneTitle: string;
  goneMessage: string;
}) {
  const { connection } = hub.useHubStatus();
  if (storage.status === 'ready') {
    return (
      <EmptyState
        title={goneTitle}
        message={goneMessage}
        action={{ label: text.backToSystem, onPress: () => goBackTo(systemId) }}
      />
    );
  }
  if (storage.status === 'failed') {
    return (
      <ErrorState
        title={text.failedTitle}
        message={text.failedMessage}
        onRetry={() => hub.refresh()}
      />
    );
  }
  if (offline.includes(connection)) {
    return (
      <ErrorState
        title={text.unreachableTitle}
        message={text.unreachableMessage}
        onRetry={() => hub.refresh()}
      />
    );
  }
  return (
    <View accessible accessibilityLabel={text.loading} style={styles.gap}>
      <Skeleton height={28} width="60%" />
      <Skeleton height={16} width="40%" />
      <Skeleton height={160} borderRadius={radius.card} />
    </View>
  );
}

export function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <Card style={styles.section}>
      <AppText variant="headline" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </Card>
  );
}

/** A label above its value. */
export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact} accessible>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <AppText selectable style={styles.factValue}>
        {value}
      </AppText>
    </View>
  );
}

interface StackState {
  index: number;
  routes: readonly { name: string; params?: object }[];
}

/** Whether the screen below this one in the stack shows that system. */
export function cameFromSystem(state: StackState | undefined, systemId: string): boolean {
  // Routes after `index` are preloaded, not below this screen.
  const previous = state?.routes[state.index - 1];
  return (
    previous?.name === 'system/[id]' &&
    (previous.params as { id?: unknown } | undefined)?.id === systemId
  );
}

/** The system a disk or pool belongs to: goes back to it, or opens it after a deep link. */
export function SystemFact({ systemId }: { systemId: string }) {
  const palette = usePalette();
  const navigation = useNavigation();
  const openSystem = () => {
    if (cameFromSystem(navigation.getState() as StackState | undefined, systemId)) router.back();
    else router.push({ pathname: '/system/[id]', params: { id: systemId } });
  };
  const name = hub.useSystem(systemId, (s) => s?.name ?? null);
  const shown = name ?? text.unknownSystem;
  return (
    <Pressable
      onPress={openSystem}
      accessibilityRole="link"
      accessibilityLabel={`${text.facts.system}: ${shown}`}
      accessibilityHint={text.openSystemHint}
      style={({ pressed }) => [styles.fact, styles.link, pressed && styles.pressed]}>
      <View style={styles.flex}>
        <AppText variant="caption" color="textMuted">
          {text.facts.system}
        </AppText>
        <AppText style={styles.factValue}>{shown}</AppText>
      </View>
      <Icon name="chevronRight" color={palette.textMuted} size={18} />
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space.md },
  back: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  section: { gap: space.xs },
  fact: { paddingVertical: space.xs, gap: 2 },
  link: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center' },
  factValue: { fontFamily: font.medium },
});
