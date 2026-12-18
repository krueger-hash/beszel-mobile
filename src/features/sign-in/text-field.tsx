import type { ComponentRef, Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { AppText } from '@/components/app-text';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

export interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** A labelled text input in the app's style. */
export function TextField({ label, hint, style, ref, ...rest }: TextFieldProps) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <AppText variant="caption" color="textMuted" style={styles.label}>
        {label}
      </AppText>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={palette.textMuted}
        style={[styles.input, { backgroundColor: palette.card, color: palette.text }, style]}
        {...rest}
      />
      {hint ? (
        <AppText variant="caption" color="textMuted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  label: { fontFamily: font.medium },
  input: {
    minHeight: touchTarget + 4,
    borderRadius: radius.control - 8,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontFamily: font.regular,
    fontSize: 16,
  },
});
