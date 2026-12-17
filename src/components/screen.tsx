import type { PropsWithChildren } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { useFloatingBarClearance } from './floating-bar';

/** A scrolling top level screen with a large title. Long lists should use FlashList instead. */
export function Screen({ title, children }: PropsWithChildren<{ title: string }>) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useFloatingBarClearance();
  return (
    <ScrollView
      style={{ backgroundColor: palette.background }}
      contentContainerStyle={{
        paddingTop: insets.top + space.xl,
        paddingBottom: bottom,
        paddingHorizontal: space.lg,
        gap: space.lg,
      }}>
      <AppText variant="largeTitle" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </ScrollView>
  );
}
