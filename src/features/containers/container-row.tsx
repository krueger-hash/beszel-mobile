import { memo } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { formatBytes, formatPercent, formatRate } from '@/components/format';
import { containers, hub, type Container } from '@/hub';
import { font, radius, space, touchTarget, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { statusWords, toneOf, type RowTone } from './model';
import { text } from './text';

export interface ContainerRowProps {
  id: string;
  /** Leave the system name out, as in a list grouped by system. */
  hideSystem?: boolean;
  /** The values are saved data, not live. */
  stale?: boolean;
  onPress: (id: string) => void;
}

const toneColor: Record<RowTone, keyof Palette> = {
  down: 'down',
  attention: 'attention',
  normal: 'textMuted',
};

export function formatValues(container: Container) {
  return {
    cpu:
      container.cpuPercent === null ? '–' : formatPercent(container.cpuPercent, { precise: true }),
    memory: container.memoryBytes === null ? '–' : formatBytes(container.memoryBytes),
    network:
      container.networkBytesPerSecond === null ? '–' : formatRate(container.networkBytesPerSecond),
  };
}

/** One container: name, image, status and health in words, and its current use. */
function ContainerRowBase({ id, hideSystem = false, stale = false, onPress }: ContainerRowProps) {
  const container = containers.useContainer(id);
  const system = hub.useSystem(container?.systemId ?? '', (s) =>
    s ? { name: s.name, status: s.status } : null,
  );
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  if (!container) return null;

  const tone = toneOf(container);
  const status = statusWords(container);
  const systemName = system?.name ?? text.unknownSystem;
  const systemNote =
    system && system.status !== 'up' ? text.systemNotUp[system.status](system.name) : null;
  const values = formatValues(container);
  const stacked = fontScale >= 1.4;
  const outline =
    tone === 'down' ? palette.downOutline : tone === 'attention' ? palette.attentionOutline : null;

  const spoken = [
    text.spokenRow({
      name: container.name,
      status,
      system: systemName,
      values: text.spokenValues(values.cpu, values.memory, values.network),
    }),
    systemNote,
    container.updateAvailable ? text.updateAvailable : null,
    stale ? text.savedValues : null,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <Pressable
      onPress={() => onPress(id)}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={text.openHint}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: palette.card, borderColor: outline ?? 'transparent' },
        stacked && styles.rowStacked,
        pressed && styles.pressed,
      ]}>
      <View style={styles.main}>
        <AppText variant="headline" numberOfLines={stacked ? 2 : 1} style={styles.name}>
          {container.name}
        </AppText>
        <AppText variant="caption" color="textMuted" numberOfLines={1}>
          {container.image}
        </AppText>
        <AppText variant="caption" color={toneColor[tone]} numberOfLines={2}>
          {status}
        </AppText>
        {hideSystem && !systemNote ? null : (
          <AppText
            variant="caption"
            color={systemNote ? 'attention' : 'textMuted'}
            numberOfLines={1}>
            {systemNote ?? systemName}
          </AppText>
        )}
        {container.updateAvailable ? (
          <AppText variant="caption" color="textMuted">
            {text.updateAvailable}
          </AppText>
        ) : null}
      </View>
      <View style={[styles.values, stacked && styles.valuesStacked]}>
        <Value value={values.cpu} color="cpu" stale={stale} />
        <Value value={values.memory} color="memory" stale={stale} />
        <Value value={values.network} color="disk" stale={stale} />
      </View>
    </Pressable>
  );
}

/** A value in its metric's colour; the list's legend names the colours. */
function Value({ value, color, stale }: { value: string; color: keyof Palette; stale: boolean }) {
  return (
    <AppText color={stale ? 'textMuted' : color} style={styles.number} numberOfLines={1}>
      {value}
    </AppText>
  );
}

/** Re-renders only when its own container, system name or props change. */
export const ContainerRow = memo(ContainerRowBase);

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + space.lg,
    borderRadius: radius.card - 4,
    borderWidth: 1.5,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  main: { flex: 1, gap: 2 },
  name: { fontSize: 16 },
  values: { gap: 2, alignItems: 'flex-end' },
  valuesStacked: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: space.lg,
  },
  number: { fontFamily: font.semibold, fontSize: 14 },
  pressed: { opacity: 0.75 },
});
