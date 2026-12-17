import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentRef, Ref } from 'react';
import { Pressable, StyleSheet, type View } from 'react-native';

import { font } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Icon, type IconName } from './icon';

interface TabButtonProps extends Omit<TabTriggerSlotProps, 'ref'> {
  ref?: Ref<ComponentRef<typeof View>>;
  icon: IconName;
  label: string;
}

export function TabButton({ icon, label, isFocused, style: _style, ...rest }: TabButtonProps) {
  const palette = usePalette();
  const color = isFocused ? 'text' : 'barText';
  return (
    <Pressable
      {...rest}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }}
      style={[styles.button, isFocused && { backgroundColor: palette.barActive }]}>
      <Icon name={icon} color={palette[color]} />
      <AppText color={color} style={styles.label} maxFontSizeMultiplier={1.2} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 28 },
  label: { fontFamily: font.medium, fontSize: 11 },
});
