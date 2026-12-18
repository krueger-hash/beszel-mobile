import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { formatRelativeTime } from '@/components/format';
import { StaleBanner } from '@/components/stale-banner';
import type { HubStatus } from '@/hub';
import { font, radius, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { text } from './text';

export interface ConnectionNoticeProps {
  status: HubStatus;
  /** Whether any systems are on screen; without them the list shows a full-size state. */
  hasData: boolean;
  onRetry: () => void;
  onSignInAgain: () => void;
}

/** Says how fresh the systems on screen are, whenever they are not live. */
export function ConnectionNotice({
  status,
  hasData,
  onRetry,
  onSignInAgain,
}: ConnectionNoticeProps) {
  const palette = usePalette();
  const { connection, dataTime } = status;
  const age = dataTime === null ? null : formatRelativeTime(dataTime);

  if (connection === 'signInRequired') {
    return (
      <View
        accessibilityRole="alert"
        style={[
          styles.banner,
          { backgroundColor: palette.card, borderColor: palette.attentionOutline },
        ]}>
        <AppText style={styles.strong}>{text.notice.signInRequired}</AppText>
        {hasData && dataTime !== null ? (
          <AppText variant="caption" color="textMuted">
            {text.notice.savedDataFrom(formatRelativeTime(dataTime))}
          </AppText>
        ) : null}
        <Button label={text.notice.signInAgain} onPress={onSignInAgain} />
      </View>
    );
  }
  if (!hasData) return null;
  if (connection === 'unreachable' && dataTime !== null) {
    return <StaleBanner savedAt={dataTime} reason={text.notice.unreachable} onRetry={onRetry} />;
  }
  let line: string | null = null;
  if (connection === 'connecting') {
    line = age ? `${text.notice.updatedAgo(age)} · ${text.notice.updating}` : text.notice.updating;
  } else if (connection === 'reconnecting') {
    line = age
      ? `${text.notice.updatedAgo(age)} · ${text.notice.reconnecting}`
      : text.notice.reconnecting;
  } else if (connection === 'polling') {
    line = age ? `${text.notice.updatedAgo(age)}. ${text.notice.polling}` : text.notice.polling;
  }
  if (!line) return null;
  return (
    <AppText variant="caption" color="textMuted" accessibilityLiveRegion="polite">
      {line}
    </AppText>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.card - 6, borderWidth: 1.5, padding: space.lg, gap: space.sm },
  strong: { fontFamily: font.semibold },
});
