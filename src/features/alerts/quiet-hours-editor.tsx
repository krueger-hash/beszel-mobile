/**
 * Quiet hours: the list, and creating or changing one window, daily or once, for all systems
 * or one. Entered and shown in the phone's local time; the hub module stores UTC.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { formatDate } from '@/components/format';
import { Icon } from '@/components/icon';
import { SegmentedControl } from '@/components/segmented-control';
import {
  addLocalDays,
  alerts,
  checkQuietHoursInput,
  hub,
  newQuietHoursInput,
  toQuietHoursInput,
  type LocalDateTime,
  type LocalTime,
  type QuietHoursInput,
  type QuietHoursRepeat,
} from '@/hub';
import { space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { confirm } from './alert-editor';
import {
  ChoiceRow,
  EditorScreen,
  InlineMessage,
  NumberField,
  Section,
  WideButton,
  useSingleFlight,
} from './controls';
import { wallTime } from './describe';
import { QuietHoursList } from './quiet-hours-list';
import { strings } from './strings';
import { useNow } from './use-now';

export function QuietHoursScreen() {
  const now = useNow();
  return (
    <EditorScreen title={strings.quietHoursHeading}>
      <QuietHoursList now={now} heading={false} />
    </EditorScreen>
  );
}

function zoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    return '';
  }
}

function TimeFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: LocalTime;
  onChange: (value: LocalTime) => void;
}) {
  return (
    <View style={styles.time}>
      <View style={styles.part}>
        <NumberField
          label={`${label} ${strings.hour}`}
          value={value.hour}
          onChange={(hour) => onChange({ ...value, hour })}
          step={1}
          min={0}
          max={23}
        />
      </View>
      <View style={styles.part}>
        <NumberField
          label={`${label} ${strings.minute}`}
          value={value.minute}
          onChange={(minute) => onChange({ ...value, minute })}
          step={5}
          min={0}
          max={59}
        />
      </View>
    </View>
  );
}

function DateStepper({
  label,
  value,
  onChange,
  now,
}: {
  label: string;
  value: LocalDateTime;
  onChange: (value: LocalDateTime) => void;
  now: number;
}) {
  const palette = usePalette();
  const text = formatDate(wallTime(value), now);
  const button = (direction: 1 | -1) => (
    <Pressable
      onPress={() => onChange(addLocalDays(value, direction))}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${direction > 0 ? strings.nextDay : strings.previousDay}`}
      style={({ pressed }) => [
        styles.round,
        { backgroundColor: palette.raised },
        pressed && styles.pressed,
      ]}>
      <Icon name={direction > 0 ? 'chevronRight' : 'back'} color={palette.text} size={20} />
    </Pressable>
  );
  return (
    <View
      style={styles.date}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={`${label} ${strings.date}`}
      accessibilityValue={{ text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onChange(addLocalDays(value, e.nativeEvent.actionName === 'increment' ? 1 : -1))
      }>
      {button(-1)}
      <AppText variant="headline" style={styles.dateText}>
        {text}
      </AppText>
      {button(1)}
    </View>
  );
}

const validTime = (t: LocalTime) =>
  Number.isInteger(t.hour) &&
  Number.isInteger(t.minute) &&
  t.hour >= 0 &&
  t.hour <= 23 &&
  t.minute >= 0 &&
  t.minute <= 59;

function switchRepeat(
  input: QuietHoursInput,
  repeat: QuietHoursRepeat,
  now: number,
): QuietHoursInput {
  if (input.repeat === repeat) return input;
  if (repeat === 'daily') {
    const time = (t: LocalTime): LocalTime => ({ hour: t.hour, minute: t.minute });
    return { repeat, systemId: input.systemId, start: time(input.start), end: time(input.end) };
  }
  const date = new Date(now);
  const today = { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
  const start = { ...today, hour: input.start.hour, minute: input.start.minute };
  let end = { ...today, hour: input.end.hour, minute: input.end.minute };
  if (end.hour * 60 + end.minute <= start.hour * 60 + start.minute) end = addLocalDays(end, 1);
  return { repeat, systemId: input.systemId, start, end };
}

export function QuietHoursEditorScreen({ id }: { id: string | null }) {
  const now = useNow();
  const { windows, loaded } = alerts.useQuietHours();
  const systemIds = hub.useSystemIds();
  const existing = id ? windows.find((w) => w.id === id) : undefined;
  const [input, setInput] = useState<QuietHoursInput | null>(() =>
    existing ? toQuietHoursInput(existing, Date.now()) : id ? null : newQuietHoursInput(Date.now()),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const singleFlight = useSingleFlight();

  // A window that arrives after the screen opened (saved data still loading).
  if (!input && existing) setInput(toQuietHoursInput(existing, now));

  const title = id ? strings.editQuietHours : strings.newQuietHours;
  if (!input) {
    return (
      <EditorScreen title={title}>
        {loaded ? <InlineMessage text={strings.notFoundQuietHours} tone="muted" /> : null}
      </EditorScreen>
    );
  }

  const save = async () => {
    setMessage(null);
    if (!validTime(input.start) || !validTime(input.end)) {
      return setMessage(strings.thresholdProblem.notWhole);
    }
    const problem = checkQuietHoursInput(input, Date.now());
    if (problem) return setMessage(strings[problem]);
    setBusy(true);
    const result = await alerts.saveQuietHours(input, id ?? undefined);
    setBusy(false);
    if (result.ok) router.back();
    else setMessage(strings.problem[result.problem]);
  };

  const remove = async () => {
    if (!id) return;
    const ok = await confirm(strings.confirmDeleteTitle, strings.confirmDelete, strings.delete);
    if (!ok) return;
    setBusy(true);
    const result = await alerts.deleteQuietHours(id);
    setBusy(false);
    if (result.ok) router.back();
    else setMessage(strings.problem[result.problem]);
  };

  const zone = zoneName();
  return (
    <EditorScreen title={title}>
      <Section title={strings.repeat}>
        <SegmentedControl
          segments={[
            { value: 'daily', label: strings.repeatDaily },
            { value: 'once', label: strings.repeatOnce },
          ]}
          value={input.repeat}
          onChange={(repeat) => setInput(switchRepeat(input, repeat, now))}
        />
      </Section>

      <Section title={strings.start}>
        {input.repeat === 'once' ? (
          <DateStepper
            label={strings.start}
            value={input.start}
            now={now}
            onChange={(start) => setInput({ ...input, start })}
          />
        ) : null}
        <TimeFields
          label={strings.start}
          value={input.start}
          onChange={(t) =>
            setInput({ ...input, start: { ...input.start, ...t } } as QuietHoursInput)
          }
        />
      </Section>

      <Section title={strings.end}>
        {input.repeat === 'once' ? (
          <DateStepper
            label={strings.end}
            value={input.end}
            now={now}
            onChange={(end) => setInput({ ...input, end })}
          />
        ) : null}
        <TimeFields
          label={strings.end}
          value={input.end}
          onChange={(t) => setInput({ ...input, end: { ...input.end, ...t } } as QuietHoursInput)}
        />
      </Section>

      <AppText variant="caption" color="textMuted">
        {input.repeat === 'daily' ? strings.localTimeNote(zone) : strings.localTimeNoteOnce(zone)}
      </AppText>

      <Section title={strings.appliesTo}>
        <ChoiceRow
          kind="radio"
          label={strings.allSystems}
          selected={input.systemId === null}
          onPress={() => setInput({ ...input, systemId: null })}
        />
        {systemIds.map((systemId) => (
          <SystemOption
            key={systemId}
            systemId={systemId}
            selected={input.systemId === systemId}
            onPress={() => setInput({ ...input, systemId })}
          />
        ))}
      </Section>

      {message ? <InlineMessage text={message} /> : null}
      <WideButton
        label={busy ? strings.saving : strings.save}
        onPress={() => singleFlight(save)}
        disabled={busy}
      />
      {id ? (
        <WideButton
          label={strings.delete}
          onPress={() => singleFlight(remove)}
          disabled={busy}
          tone="danger"
        />
      ) : null}
    </EditorScreen>
  );
}

function SystemOption({
  systemId,
  selected,
  onPress,
}: {
  systemId: string;
  selected: boolean;
  onPress: () => void;
}) {
  const name = hub.useSystem(systemId, (s) => s?.name) ?? systemId;
  return <ChoiceRow kind="radio" label={name} selected={selected} onPress={onPress} />;
}

const styles = StyleSheet.create({
  part: { flexGrow: 1, flexBasis: 160 },
  time: { flexDirection: 'row', gap: space.md, flexWrap: 'wrap' },
  date: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  dateText: { flex: 1, textAlign: 'center' },
  round: {
    minWidth: touchTarget,
    minHeight: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
});
