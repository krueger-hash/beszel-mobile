import { BlurView } from 'expo-blur';
import type { ComponentRef, RefObject } from 'react';
import { Platform, StyleSheet, View, type ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { floatingBar, radius } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

/** Android below 12 can only blur slowly, so it gets a nearly solid bar instead. */
const canBlur = Platform.OS === 'ios' || (Platform.OS === 'android' && Platform.Version >= 31);

interface FloatingBarProps extends ViewProps {
  /** The content that scrolls underneath. Android needs it to know what to blur. */
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
}

/** The translucent navigation bar that hovers over every top level screen. */
export function FloatingBar({ blurTarget, children, style, ...rest }: FloatingBarProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View
      {...rest}
      accessibilityRole="tablist"
      style={[
        style,
        styles.bar,
        {
          bottom: insets.bottom + floatingBar.gap,
          borderColor: palette.barBorder,
          backgroundColor: canBlur ? palette.bar : palette.barNoBlur,
        },
      ]}>
      {canBlur && (
        <BlurView
          blurTarget={blurTarget}
          blurMethod="dimezisBlurViewSdk31Plus"
          intensity={40}
          tint="default"
          style={StyleSheet.absoluteFill}
        />
      )}
      <View style={styles.items}>{children}</View>
    </View>
  );
}

/** Bottom padding that keeps a screen's last row clear of the bar. */
export function useFloatingBarClearance(): number {
  return useSafeAreaInsets().bottom + floatingBar.height + floatingBar.gap * 2;
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: floatingBar.inset,
    right: floatingBar.inset,
    height: floatingBar.height,
    borderRadius: radius.bar,
    borderWidth: 1,
    overflow: 'hidden',
  },
  items: { flex: 1, flexDirection: 'row', padding: 5 },
});
