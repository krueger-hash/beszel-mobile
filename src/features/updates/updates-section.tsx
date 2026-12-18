import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import type { System } from '@/hub';
import { font, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { text } from './text';

/**
 * How many package updates the system has pending, and how many of them fix security
 * problems. Shown only when the system reports pending updates. Opens the list.
 */
export function UpdatesSection({ system }: { system: System }) {
  const palette = usePalette();
  const counts = system.packageUpdates;
  if (counts === null || counts.total <= 0) return null;
  const security = counts.security;
  const spoken = [
    text.title,
    text.summary(counts.total),
    security ? text.securityCount(security) : null,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <Card
      onPress={() =>
        router.push({ pathname: '/updates/[systemId]', params: { systemId: system.id } })
      }
      accessibilityLabel={spoken}
      accessibilityHint={text.sectionHint}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="headline">{text.title}</AppText>
          <AppText color="textMuted">{text.summary(counts.total)}</AppText>
          {security ? (
            <View style={styles.security}>
              <Icon name="warning" color={palette.attention} size={16} />
              <AppText color="attention" style={styles.securityText}>
                {text.securityCount(security)}
              </AppText>
            </View>
          ) : null}
        </View>
        <Icon name="chevronRight" color={palette.textMuted} size={18} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  security: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  securityText: { fontFamily: font.medium },
});
