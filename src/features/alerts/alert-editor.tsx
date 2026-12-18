/**
 * Choosing what to watch, then setting one kind of alert for one or several systems with the
 * limits, units and defaults Beszel uses. Overwriting or removing on several systems asks
 * first; a refusal by the hub is shown in words and the input stays.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert as Dialog, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { formatNumber } from '@/components/format';
import { ListRow } from '@/components/list-row';
import { SegmentedControl } from '@/components/segmented-control';
import {
  ALERT_KINDS,
  alertKindSpec,
  alerts,
  checkDuration,
  checkThreshold,
  hub,
  scaleFor,
  type Alert,
  type AlertKind,
  type ThresholdProblem,
  type ThresholdScale,
  type ThresholdSpec,
} from '@/hub';
import { space } from '@/theme/tokens';

import {
  ChoiceRow,
  EditorScreen,
  InlineMessage,
  NumberField,
  Section,
  WideButton,
  useSingleFlight,
} from './controls';
import { formatAlertValue, kindName } from './describe';
import { strings } from './strings';

/** Asks before a change to several systems; resolves true to go ahead. */
export function confirm(title: string, message: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    Dialog.alert(
      title,
      message,
      [
        { text: strings.cancel, style: 'cancel', onPress: () => resolve(false) },
        { text: action, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function AlertKindsScreen() {
  const all = alerts.useAlerts();
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of all) map.set(a.kind, (map.get(a.kind) ?? 0) + 1);
    return map;
  }, [all]);
  return (
    <EditorScreen title={strings.kindsTitle}>
      <AppText color="textMuted">{strings.kindsExplain}</AppText>
      <View style={styles.list}>
        {ALERT_KINDS.map(({ kind }) => {
          const count = counts.get(kind) ?? 0;
          return (
            <ListRow
              key={kind}
              title={kindName(kind)}
              subtitle={`${strings.kindDescription[kind]}. ${count > 0 ? strings.onSystems(count) : strings.notSet}`}
              onPress={() => router.push(`/alerts/edit?kind=${kind}`)}
            />
          );
        })}
      </View>
    </EditorScreen>
  );
}

/** What an existing alert is set to, such as "above 80% for 10 minutes". */
function settingOf(alert: Alert): string {
  const spec = alertKindSpec(alert.kind);
  const parts: string[] = [];
  if (spec?.threshold) parts.push(formatAlertValue(spec.threshold, alert.threshold));
  if (spec?.duration) parts.push(strings.minutes(alert.durationMinutes));
  return parts.join(', ');
}

function thresholdMessage(
  problem: ThresholdProblem,
  min: number,
  max: number,
  format: (n: number) => string,
): string {
  const words = strings.thresholdProblem[problem];
  if (typeof words === 'string') return words;
  return words(format(problem === 'tooLow' ? min : max));
}

function SystemChoice({
  systemId,
  existing,
  selected,
  onToggle,
}: {
  systemId: string;
  existing: Alert | undefined;
  selected: boolean;
  onToggle: () => void;
}) {
  const name = hub.useSystem(systemId, (s) => s?.name) ?? systemId;
  const setting = existing ? settingOf(existing) : '';
  return (
    <ChoiceRow
      kind="checkbox"
      label={name}
      detail={existing ? (setting ? strings.hasAlert(setting) : strings.hasAlertPlain) : undefined}
      selected={selected}
      onPress={onToggle}
    />
  );
}

export function AlertEditorScreen({ kind, systemId }: { kind: AlertKind; systemId?: string }) {
  const spec = alertKindSpec(kind)!;
  const systemIds = hub.useSystemIds();
  const all = alerts.useAlerts();
  const existing = useMemo(
    () => new Map(all.filter((a) => a.kind === kind).map((a) => [a.systemId, a])),
    [all, kind],
  );

  const [selected, setSelected] = useState<ReadonlySet<string>>(() =>
    systemId ? new Set([systemId]) : new Set(existing.keys()),
  );
  const first = [...selected].map((id) => existing.get(id)).find((a) => a !== undefined);
  const threshold: ThresholdSpec | null = spec.threshold;
  const [scale, setScale] = useState<ThresholdScale | null>(() =>
    threshold ? scaleFor(threshold, first?.threshold ?? threshold.default) : null,
  );
  const [entered, setEntered] = useState(() =>
    threshold
      ? Number(((first?.threshold ?? threshold.default) / (scale?.factor ?? 1)).toFixed(6))
      : 0,
  );
  const [minutes, setMinutes] = useState(first?.durationMinutes || spec.duration?.default || 0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const singleFlight = useSingleFlight();

  const chosen = systemIds.filter((id) => selected.has(id));
  const withAlert = chosen.filter((id) => existing.has(id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const unitLabel = (s: ThresholdScale | null) =>
    s?.unit === 'gigabytesPerSecond' ? strings.unitGB : s ? strings.unitMB : undefined;
  const min = scale?.min ?? threshold?.min ?? 0;
  const max = scale?.max ?? threshold?.max ?? 0;
  const step = scale?.step ?? threshold?.step ?? 1;
  const suffix =
    threshold?.unit === 'percent'
      ? '%'
      : threshold?.unit === 'celsius'
        ? '°C'
        : threshold?.unit === 'days'
          ? strings.unitDays
          : unitLabel(scale);

  const thresholdCheck = threshold ? checkThreshold(threshold, entered, scale) : null;
  const durationCheck = spec.duration ? checkDuration(spec.duration, minutes) : null;
  const fieldProblem =
    thresholdCheck && !thresholdCheck.ok
      ? thresholdMessage(thresholdCheck.problem, min, max, (n) => formatNumber(n, 1))
      : durationCheck && !durationCheck.ok
        ? thresholdMessage(durationCheck.problem, spec.duration!.min, spec.duration!.max, (n) =>
            formatNumber(n),
          )
        : null;

  const save = async () => {
    setMessage(null);
    if (chosen.length === 0) return setMessage(strings.chooseSystems);
    if (fieldProblem) return setMessage(fieldProblem);
    if (chosen.length > 1 && withAlert.length > 0) {
      const ok = await confirm(
        strings.confirmOverwriteTitle,
        strings.confirmOverwrite(withAlert.length, kindName(kind)),
        strings.replace,
      );
      if (!ok) return;
    }
    setBusy(true);
    const result = await alerts.saveAlerts({
      kind,
      threshold: thresholdCheck?.ok ? thresholdCheck.value : 0,
      durationMinutes: durationCheck?.ok ? durationCheck.value : 0,
      systemIds: chosen,
      overwrite: true,
    });
    setBusy(false);
    if (result.ok) router.back();
    else setMessage(strings.problem[result.problem]);
  };

  const remove = async () => {
    setMessage(null);
    if (withAlert.length > 1) {
      const ok = await confirm(
        strings.confirmRemoveTitle,
        strings.confirmRemove(withAlert.length, kindName(kind)),
        strings.remove,
      );
      if (!ok) return;
    }
    setBusy(true);
    const result = await alerts.removeAlerts({ kind, systemIds: withAlert });
    setBusy(false);
    if (result.ok) router.back();
    else setMessage(strings.problem[result.problem]);
  };

  return (
    <EditorScreen title={kindName(kind)}>
      <AppText color="textMuted">{strings.kindDescription[kind]}</AppText>

      {threshold ? (
        <Section title={strings.threshold}>
          {threshold.scales ? (
            <SegmentedControl
              segments={threshold.scales.map((s) => ({ value: s.unit, label: unitLabel(s)! }))}
              value={scale!.unit}
              onChange={(unit) => {
                const next = threshold.scales!.find((s) => s.unit === unit)!;
                const stored = Number.isFinite(entered)
                  ? entered * (scale?.factor ?? 1)
                  : threshold.default;
                const converted = Math.round(stored / next.factor / next.step) * next.step;
                setEntered(Number(Math.min(next.max, Math.max(next.min, converted)).toFixed(6)));
                setScale(next);
              }}
            />
          ) : null}
          <NumberField
            label={strings.threshold}
            value={entered}
            onChange={setEntered}
            step={step}
            min={min}
            max={max}
            suffix={suffix}
            decimal={!threshold.whole}
          />
          <AppText variant="caption" color="textMuted">
            {strings.thresholdRange(
              threshold.direction,
              formatNumber(min, 1),
              formatNumber(max, 1),
              suffix ?? '',
            )}
          </AppText>
        </Section>
      ) : (
        <AppText color="textMuted">
          {kind === 'Status' ? strings.noThresholdStatus : strings.noThreshold}
        </AppText>
      )}

      {spec.duration ? (
        <Section title={strings.duration}>
          <AppText variant="caption" color="textMuted">
            {strings.durationExplain}
          </AppText>
          <NumberField
            label={strings.duration}
            value={minutes}
            onChange={setMinutes}
            step={1}
            min={spec.duration.min}
            max={spec.duration.max}
            suffix={strings.unitMinutes}
          />
        </Section>
      ) : (
        <AppText color="textMuted">{strings.noDuration}</AppText>
      )}

      <Section title={strings.systems}>
        {systemIds.length === 0 ? (
          <AppText color="textMuted">{strings.noSystems}</AppText>
        ) : (
          <>
            <Button
              label={chosen.length === systemIds.length ? strings.selectNone : strings.selectAll}
              onPress={() =>
                setSelected(chosen.length === systemIds.length ? new Set() : new Set(systemIds))
              }
            />
            <View style={styles.list}>
              {systemIds.map((id) => (
                <SystemChoice
                  key={id}
                  systemId={id}
                  existing={existing.get(id)}
                  selected={selected.has(id)}
                  onToggle={() => toggle(id)}
                />
              ))}
            </View>
          </>
        )}
      </Section>

      {message ? <InlineMessage text={message} /> : null}
      <WideButton
        label={busy ? strings.saving : strings.save}
        onPress={() => singleFlight(save)}
        disabled={busy}
      />
      {withAlert.length > 0 ? (
        <WideButton
          label={strings.removeFrom(withAlert.length)}
          onPress={() => singleFlight(remove)}
          disabled={busy}
          tone="danger"
        />
      ) : null}
    </EditorScreen>
  );
}

const styles = StyleSheet.create({ list: { gap: space.sm } });
