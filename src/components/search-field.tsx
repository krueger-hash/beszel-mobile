import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { Icon } from './icon';

export interface SearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
}

/** A search box with a clear button. */
export function SearchField({ value, onChangeText, placeholder = 'Search' }: SearchFieldProps) {
  const palette = usePalette();
  return (
    <View style={[styles.field, { backgroundColor: palette.card }]}>
      <Icon name="search" color={palette.textMuted} size={20} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.textMuted}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={[styles.input, { color: palette.text }]}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          style={styles.clear}>
          <Icon name="close" color={palette.textMuted} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: touchTarget,
    borderRadius: radius.control,
    paddingLeft: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  input: { flex: 1, fontFamily: font.regular, fontSize: 16, paddingVertical: space.sm },
  clear: {
    width: touchTarget,
    height: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
