import { StyleSheet, View } from 'react-native';

import { space } from '@/theme/tokens';

import { AppText } from './app-text';
import { Card } from './card';

export interface AlertCardProps {
  /** The system the alert watches, such as "nas-01". */
  systemName: string;
  /** What is wrong, such as "Disk at 91%". */
  title: string;
  /** How long and how far, such as "Above 90% for 10 min". */
  detail: string;
  /** When it became active, as text, such as "09:31". */
  time: string;
  /** Down alerts are red; all other active alerts amber. */
  tone: 'down' | 'attention';
  onPress?: () => void;
}

/** An active alert, outlined in red or amber, with words saying what is wrong. */
export function AlertCard({ systemName, title, detail, time, tone, onPress }: AlertCardProps) {
  return (
    <Card
      tone={tone}
      onPress={onPress}
      accessibilityLabel={`${systemName}, ${title}, ${detail}, since ${time}`}>
      <View style={styles.top}>
        <AppText variant="caption" color="textMuted" style={styles.flex} numberOfLines={1}>
          {systemName}
        </AppText>
        <AppText variant="caption" color="textMuted">
          {time}
        </AppText>
      </View>
      <AppText variant="title" style={styles.title}>
        {title}
      </AppText>
      <AppText variant="caption" color={tone === 'down' ? 'down' : 'attention'}>
        {detail}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
  title: { fontSize: 19, marginTop: space.xs, marginBottom: space.xs },
});
