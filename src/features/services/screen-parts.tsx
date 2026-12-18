/** Small parts shared by the services and updates screens. */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Skeleton } from '@/components/skeleton';
import { StaleBanner } from '@/components/stale-banner';
import { hub, type SystemDataState } from '@/hub';
import { radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { text } from './text';

/** Goes back, or to `fallback` when this screen was opened directly. */
export function BackButton({ fallback }: { fallback: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : fallback())}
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

/** A screen title with the system's name under it. */
export function TitleBlock({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <View>
      <AppText variant="title" accessibilityRole="header" selectable>
        {title}
      </AppText>
      {subtitle ? <AppText color="textMuted">{subtitle}</AppText> : null}
    </View>
  );
}

export function ListSkeleton({ label }: { label: string }) {
  return (
    <View accessible accessibilityLabel={label} style={styles.gap}>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} height={64} borderRadius={radius.card - 4} />
      ))}
    </View>
  );
}

/**
 * Says that saved data is shown, with its age, when the last load failed or has not finished
 * while the hub cannot be reached.
 */
export function SavedDataBanner({
  state,
  reason,
  onRetry,
}: {
  state: SystemDataState<unknown>;
  reason: string;
  onRetry: () => void;
}) {
  const { connection } = hub.useHubStatus();
  const reachable = connection === 'live' || connection === 'polling';
  if (state.data === null || state.dataTime === null) return null;
  if (state.problem === null && (state.loaded || reachable)) return null;
  return <StaleBanner savedAt={state.dataTime} reason={reason} onRetry={onRetry} />;
}

const styles = StyleSheet.create({
  gap: { gap: space.sm },
  back: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
});
