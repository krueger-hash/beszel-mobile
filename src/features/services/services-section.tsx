import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { services, type System } from '@/hub';
import { font, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { orderServices } from './model';
import { text } from './text';

const NAMED_FAILURES = 3;

export interface ServicesSectionProps {
  system: System;
  /** False while another screen covers this one. */
  active?: boolean;
}

/**
 * The system's systemd services in short: how many, how many failed and which. Shown only
 * when the system reports services. Opens the full list.
 */
export function ServicesSection({ system, active = true }: ServicesSectionProps) {
  const counts = system.services;
  const show = counts !== null && counts.total > 0;
  const failedCount = counts?.failed ?? 0;
  // The names of failed services need the list; without failures the counts say it all.
  const list = services.useServices(system.id, active && show && failedCount > 0);
  const palette = usePalette();
  if (!show) return null;

  const failed = orderServices(list.data ?? []).filter((s) => s.state === 'failed');
  const named = failed.slice(0, NAMED_FAILURES).map((s) => s.name);
  const more = failedCount - named.length;
  const failedWords =
    failedCount === 0
      ? text.noneFailed
      : [text.failedCount(failedCount), named.length > 0 ? named.join(', ') : null]
          .filter(Boolean)
          .join(': ');

  return (
    <Card
      tone={failedCount > 0 ? 'attention' : 'normal'}
      onPress={() =>
        router.push({ pathname: '/services/[systemId]', params: { systemId: system.id } })
      }
      accessibilityLabel={`${text.title}. ${text.summary(counts.total)}. ${failedWords}${more > 0 && named.length > 0 ? `, ${text.moreFailed(more)}` : ''}`}
      accessibilityHint={text.sectionHint}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="headline">{text.title}</AppText>
          <AppText color="textMuted">{text.summary(counts.total)}</AppText>
          <AppText color={failedCount > 0 ? 'attention' : 'textMuted'} style={styles.failed}>
            {failedWords}
            {more > 0 && named.length > 0 ? `, ${text.moreFailed(more)}` : ''}
          </AppText>
        </View>
        <Icon name="chevronRight" color={palette.textMuted} size={18} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  failed: { fontFamily: font.medium },
});
