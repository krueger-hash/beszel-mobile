import { StyleSheet, Text } from 'react-native';

import { font } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';

export interface StatusCounts {
  down: number;
  needsAttention: number;
  up: number;
  paused: number;
  pending?: number;
}

interface Part {
  text: string;
  tone: 'down' | 'attention' | 'plain';
}

/**
 * The parts of a summary such as "1 down, 1 needs attention, 5 up, 1 paused", trouble first.
 * Zero counts are left out. "Up" counts systems that are up and need no attention.
 */
export function statusParts(counts: StatusCounts): Part[] {
  const parts: Part[] = [];
  if (counts.down) parts.push({ text: `${counts.down} down`, tone: 'down' });
  if (counts.needsAttention) {
    parts.push({
      text: `${counts.needsAttention} ${counts.needsAttention === 1 ? 'needs' : 'need'} attention`,
      tone: 'attention',
    });
  }
  if (counts.up) parts.push({ text: `${counts.up} up`, tone: 'plain' });
  if (counts.paused) parts.push({ text: `${counts.paused} paused`, tone: 'plain' });
  if (counts.pending) parts.push({ text: `${counts.pending} waiting`, tone: 'plain' });
  return parts;
}

/** One line counting systems by status, with trouble in its colour and words. */
export function StatusSummary({ counts }: { counts: StatusCounts }) {
  const palette = usePalette();
  const parts = statusParts(counts);
  if (parts.length === 0) {
    return <AppText color="textMuted">No systems</AppText>;
  }
  return (
    <AppText color="textMuted" accessibilityRole="summary">
      {parts.map((part, i) => (
        <Text key={part.text}>
          <Text
            style={
              part.tone === 'plain'
                ? undefined
                : [
                    styles.strong,
                    { color: part.tone === 'down' ? palette.down : palette.attention },
                  ]
            }>
            {part.text}
          </Text>
          {i < parts.length - 1 ? ', ' : ''}
        </Text>
      ))}
    </AppText>
  );
}

const styles = StyleSheet.create({ strong: { fontFamily: font.semibold } });
