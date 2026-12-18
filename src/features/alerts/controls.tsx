/** Small controls the alert screens share: header, sections, steppers, choices, messages. */
import { router } from 'expo-router';
import { useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { strings } from './strings';

/** A pushed screen with a back button and a title, scrolling. */
export function EditorScreen({
  title,
  children,
  footer,
}: PropsWithChildren<{ title: string; footer?: ReactNode }>) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + space.md,
          paddingBottom: insets.bottom + space.xl,
          paddingHorizontal: space.lg,
          gap: space.lg,
        }}>
        <View style={styles.header}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/alerts'))}
            accessibilityRole="button"
            accessibilityLabel={strings.back}
            style={({ pressed }) => [
              styles.round,
              { backgroundColor: palette.card },
              pressed && styles.pressed,
            ]}>
            <Icon name="back" color={palette.text} size={22} />
          </Pressable>
          <AppText variant="title" accessibilityRole="header" style={styles.flex}>
            {title}
          </AppText>
        </View>
        {children}
        {footer}
      </ScrollView>
    </View>
  );
}

export function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <AppText variant="headline" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** Says what went wrong, announced to screen readers. */
export function InlineMessage({ text, tone = 'down' }: { text: string; tone?: 'down' | 'muted' }) {
  const palette = usePalette();
  return (
    <View style={styles.message} accessibilityRole="alert" accessibilityLiveRegion="polite">
      {tone === 'down' ? <Icon name="warning" color={palette.down} size={18} /> : null}
      <AppText color={tone === 'down' ? 'down' : 'textMuted'} style={styles.flex}>
        {text}
      </AppText>
    </View>
  );
}

/** A selectable row: a radio choice or a checkbox, with words beside the mark. */
export function ChoiceRow({
  label,
  detail,
  selected,
  onPress,
  kind,
}: {
  label: string;
  detail?: string;
  selected: boolean;
  onPress: () => void;
  kind: 'radio' | 'checkbox';
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={kind}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={kind === 'radio' ? { selected } : { checked: selected }}
      style={({ pressed }) => [
        styles.choice,
        { backgroundColor: palette.card, borderColor: selected ? palette.text : 'transparent' },
        pressed && styles.pressed,
      ]}>
      <View
        style={[
          kind === 'radio' ? styles.radio : styles.checkbox,
          { borderColor: selected ? palette.text : palette.textMuted },
          selected && kind === 'checkbox' && { backgroundColor: palette.text },
        ]}>
        {selected ? (
          kind === 'radio' ? (
            <View style={[styles.radioDot, { backgroundColor: palette.text }]} />
          ) : (
            <Icon name="check" color={palette.background} size={16} />
          )
        ) : null}
      </View>
      <View style={styles.flex}>
        <AppText style={styles.choiceLabel}>{label}</AppText>
        {detail ? (
          <AppText variant="caption" color="textMuted">
            {detail}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

function trimNumber(value: number): string {
  return String(Number(value.toFixed(6)));
}

/**
 * A number with − and + buttons and a field to type it. Screen readers get one adjustable
 * control. `onChange` receives NaN while the text is not a number.
 */
export function NumberField({
  label,
  value,
  onChange,
  step,
  min,
  max,
  suffix,
  decimal = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step: number;
  min: number;
  max: number;
  suffix?: string;
  decimal?: boolean;
}) {
  const palette = usePalette();
  const [text, setText] = useState(Number.isFinite(value) ? trimNumber(value) : '');
  const [shownValue, setShownValue] = useState(value);
  if (!Object.is(shownValue, value)) {
    // Follow changes made elsewhere, such as a unit switch, but keep what is being typed.
    setShownValue(value);
    if (Number.isFinite(value) && Number(text.replace(',', '.')) !== value) {
      setText(trimNumber(value));
    }
  }
  const nudge = (direction: 1 | -1) => {
    const base = Number.isFinite(value) ? value : min;
    const next = Math.min(max, Math.max(min, Number((base + direction * step).toFixed(6))));
    setText(trimNumber(next));
    onChange(next);
  };
  const shown = `${Number.isFinite(value) ? trimNumber(value) : ''}${suffix ? ` ${suffix}` : ''}`;
  return (
    // The input itself is the adjustable element, so a screen reader can both swipe the value
    // up and down and double tap to type one. The step buttons stay reachable as well.
    <View style={styles.stepper}>
      <StepButton
        label={strings.decrease(label)}
        icon="−"
        onPress={() => nudge(-1)}
        disabled={value <= min}
      />
      <View style={[styles.field, { backgroundColor: palette.card }]}>
        <TextInput
          value={text}
          onChangeText={(next) => {
            setText(next);
            const parsed = next.trim() === '' ? Number.NaN : Number(next.replace(',', '.'));
            onChange(parsed);
          }}
          keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
          accessibilityLabel={label}
          accessibilityRole="adjustable"
          accessibilityValue={{ text: shown }}
          // No 'activate' action: declaring one would replace the double tap that opens the keyboard.
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const action = e.nativeEvent.actionName;
            if (action === 'increment' || action === 'decrement') {
              nudge(action === 'increment' ? 1 : -1);
            }
          }}
          selectTextOnFocus
          style={[styles.input, { color: palette.text }]}
        />
        {suffix ? (
          <AppText
            color="textMuted"
            style={styles.suffix}
            importantForAccessibility="no"
            accessibilityElementsHidden>
            {suffix}
          </AppText>
        ) : null}
      </View>
      <StepButton
        label={strings.increase(label)}
        icon="+"
        onPress={() => nudge(1)}
        disabled={value >= max}
      />
    </View>
  );
}

function StepButton({
  label,
  icon,
  onPress,
  disabled,
}: {
  label: string;
  icon: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.round,
        { backgroundColor: palette.raised },
        (pressed || disabled) && styles.pressed,
      ]}>
      <AppText style={styles.stepIcon}>{icon}</AppText>
    </Pressable>
  );
}

/** A full-width pill button; `danger` for removing. */
export function WideButton({
  label,
  onPress,
  disabled = false,
  tone = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'danger' | 'plain';
}) {
  const palette = usePalette();
  const background =
    tone === 'primary' ? palette.text : tone === 'danger' ? palette.card : palette.raised;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.wide,
        { backgroundColor: background },
        tone === 'danger' && { borderColor: palette.downOutline, borderWidth: 1.5 },
        (pressed || disabled) && styles.pressed,
      ]}>
      <AppText
        style={styles.wideLabel}
        color={tone === 'primary' ? 'background' : tone === 'danger' ? 'down' : 'text'}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  round: {
    minWidth: touchTarget,
    minHeight: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  section: { gap: space.sm },
  message: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  choice: {
    minHeight: touchTarget + space.md,
    borderRadius: radius.card - 6,
    borderWidth: 1.5,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  choiceLabel: { fontFamily: font.medium },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  field: {
    flex: 1,
    minHeight: touchTarget,
    borderRadius: radius.control,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
  },
  input: { flex: 1, fontFamily: font.semibold, fontSize: 17, paddingVertical: space.sm },
  suffix: { marginLeft: space.xs },
  stepIcon: { fontFamily: font.semibold, fontSize: 22 },
  wide: {
    minHeight: touchTarget + 4,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  wideLabel: { fontFamily: font.semibold, fontSize: 16 },
});

/**
 * Runs one change at a time: a second tap while one is saving does nothing, even before the
 * disabled state has rendered.
 */
export function useSingleFlight(): (task: () => Promise<void>) => Promise<void> {
  const running = useRef(false);
  return async (task) => {
    if (running.current) return;
    running.current = true;
    try {
      await task();
    } finally {
      running.current = false;
    }
  };
}
