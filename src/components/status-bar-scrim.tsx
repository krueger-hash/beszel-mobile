import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePalette } from '@/theme/use-palette';

/**
 * A strip of screen background behind the status bar, so its icons stay readable over
 * content that scrolls under them. Place it after the scrolling content.
 */
export function StatusBarScrim() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={[styles.scrim, { height: insets.top, backgroundColor: palette.background }]}
    />
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0.94 },
});
