import { Alert, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { hub, type SavedHub } from '@/hub';
import { space } from '@/theme/tokens';

import type { SettingsActions } from './sections';
import { text } from './text';

/** Every saved hub, with switching, signing in again and removing; then adding one. */
export function HubsSection({ addHub, signInAgain }: SettingsActions) {
  const hubs = hub.useSavedHubs();
  const active = hub.useActiveHub();
  return (
    <View style={styles.list}>
      {hubs.map((h) => (
        <HubCard
          key={h.id}
          hub={h}
          active={h.id === active?.id}
          onSignInAgain={() => signInAgain(h.id)}
        />
      ))}
      <Button label={text.addHub} onPress={addHub} />
    </View>
  );
}

function confirmRemove(saved: SavedHub) {
  Alert.alert(text.removeTitle(saved.label), text.removeMessage, [
    { text: text.cancel, style: 'cancel' },
    {
      text: text.removeConfirm,
      style: 'destructive',
      onPress: () => void hub.removeHub(saved.id),
    },
  ]);
}

function HubCard({
  hub: saved,
  active,
  onSignInAgain,
}: {
  hub: SavedHub;
  active: boolean;
  onSignInAgain: () => void;
}) {
  const details = [
    saved.email,
    saved.version ? text.version(saved.version) : text.versionUnknown,
    saved.role === 'readonly' ? text.readonly : null,
  ].filter(Boolean);
  return (
    <Card tone={saved.signInRequired ? 'attention' : 'normal'} style={styles.card}>
      <View accessible style={styles.text}>
        <AppText variant="headline">{saved.label}</AppText>
        {details.map((line) => (
          <AppText key={line} variant="caption" color="textMuted">
            {line}
          </AppText>
        ))}
        {saved.insecure ? (
          <AppText variant="caption" color="attention">
            {text.insecure}
          </AppText>
        ) : null}
        {saved.signInRequired ? (
          <AppText variant="caption" color="attention">
            {text.signInExpired}
          </AppText>
        ) : null}
        {active ? (
          <AppText variant="caption" color="textMuted">
            {text.inUse}
          </AppText>
        ) : null}
      </View>
      <View style={styles.actions}>
        {!active ? (
          <Button
            label={text.useHub}
            accessibilityLabel={text.useHubLabel(saved.label)}
            onPress={() => hub.switchHub(saved.id)}
          />
        ) : null}
        {saved.signInRequired ? (
          <Button
            label={text.signInAgain}
            accessibilityLabel={text.signInAgainLabel(saved.label)}
            onPress={onSignInAgain}
          />
        ) : null}
        <Button
          label={text.remove}
          accessibilityLabel={text.removeLabel(saved.label)}
          onPress={() => confirmRemove(saved)}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  card: { gap: space.md },
  text: { gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
