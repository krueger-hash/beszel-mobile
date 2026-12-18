import { useState, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { formatClock, formatDate, formatNumber } from '@/components/format';
import type { ContainerInfo, NamedValue } from '@/hub';
import { font, space, touchTarget } from '@/theme/tokens';

import { text } from './text';

const t = text.info;

function when(time: number | null): string | null {
  return time === null ? null : `${formatDate(time)}, ${formatClock(time)}`;
}

/** What Docker reports about the container. Lives only on screen; nothing is saved. */
export function ContainerInfoView({ info }: { info: ContainerInfo }) {
  const overview: [string, string | null][] = [
    [t.state, info.state],
    [t.health, info.healthStatus],
    [t.failingStreak, info.failingStreak ? formatNumber(info.failingStreak) : null],
    [t.started, when(info.startedAt)],
    [t.created, when(info.createdAt)],
    [t.exitCode, info.exitCode === null || info.state === 'running' ? null : String(info.exitCode)],
    [t.restarts, info.restartCount === null ? null : formatNumber(info.restartCount)],
    [t.oomKilled, info.oomKilled ? t.yes : null],
    [t.restartPolicy, info.restartPolicy],
    [t.workingDir, info.workingDir],
    [t.user, info.user],
    [t.hostname, info.hostname],
    [t.networkMode, info.networkMode],
    [t.fullId, info.fullId],
  ];
  return (
    <View style={styles.box}>
      <Section title={t.overview}>
        {overview.map(([label, value]) =>
          value ? <Field key={label} label={label} value={value} /> : null,
        )}
      </Section>
      {info.command ? (
        <Section title={t.command} note={t.commandNote}>
          <SecretField entry={{ name: t.command, value: info.command }} />
        </Section>
      ) : null}
      {info.ports.length > 0 ? (
        <Section title={t.ports}>
          {info.ports.map((p) => (
            <Field key={p.container} label={p.container} value={p.host ?? t.notPublished} />
          ))}
        </Section>
      ) : null}
      {info.networks.length > 0 ? (
        <Section title={t.networks}>
          {info.networks.map((n) => (
            <Field key={n.name} label={n.name} value={n.ipAddress ?? t.noAddress} />
          ))}
        </Section>
      ) : null}
      {info.mounts.length > 0 ? (
        <Section title={t.mounts}>
          {info.mounts.map((m) => (
            <Field
              key={m.destination}
              label={m.destination}
              value={[m.source, m.type, m.readOnly ? t.readOnly : null].filter(Boolean).join(' · ')}
            />
          ))}
        </Section>
      ) : null}
      {info.environment.length > 0 ? (
        <Section title={t.environment} note={t.environmentNote}>
          {info.environment.map((entry, i) => (
            <SecretField key={`${entry.name}-${i}`} entry={entry} />
          ))}
        </Section>
      ) : null}
      {info.labels.length > 0 ? (
        <Section title={t.labels} note={t.labelsNote}>
          {info.labels.map((l) => (
            <SecretField key={l.name} entry={l} />
          ))}
        </Section>
      ) : null}
    </View>
  );
}

function Section({ title, note, children }: PropsWithChildren<{ title: string; note?: string }>) {
  return (
    <Card style={styles.section}>
      <AppText variant="headline" accessibilityRole="header">
        {title}
      </AppText>
      {note ? (
        <AppText variant="caption" color="textMuted">
          {note}
        </AppText>
      ) : null}
      {children}
    </Card>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <AppText variant="caption" color="textMuted" selectable>
        {label}
      </AppText>
      <AppText selectable style={styles.value}>
        {value}
      </AppText>
    </View>
  );
}

/** A value that may be secret, such as an environment variable: hidden until tapped. */
function SecretField({ entry }: { entry: NamedValue }) {
  const [shown, setShown] = useState(false);
  return (
    <Pressable
      onPress={() => setShown((s) => !s)}
      accessibilityRole="button"
      accessibilityLabel={
        shown ? `${entry.name}: ${entry.value}` : `${entry.name}: ${t.hiddenValue}`
      }
      accessibilityHint={shown ? t.hideValue(entry.name) : t.showValue(entry.name)}
      accessibilityState={{ expanded: shown }}
      style={({ pressed }) => [styles.field, styles.secret, pressed && styles.pressed]}>
      <AppText variant="caption" color="textMuted">
        {entry.name}
      </AppText>
      {shown ? (
        <AppText selectable style={styles.value}>
          {entry.value}
        </AppText>
      ) : (
        <AppText color="textMuted" style={styles.value}>
          {`•••••• ${t.hiddenValue}`}
        </AppText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.md },
  section: { gap: space.sm },
  field: { gap: 2, paddingVertical: space.xs },
  secret: { minHeight: touchTarget, justifyContent: 'center' },
  value: { fontFamily: font.regular, fontSize: 15 },
  pressed: { opacity: 0.6 },
});
