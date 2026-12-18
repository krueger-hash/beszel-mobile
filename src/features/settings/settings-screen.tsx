import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';
import { space } from '@/theme/tokens';

import { settingsSections, type SettingsActions } from './sections';
import { text } from './text';

/** The settings tab: one titled group per entry in `settingsSections`. */
export function SettingsScreen(actions: SettingsActions) {
  return (
    <Screen title={text.title}>
      {settingsSections.map(({ key, title, Component }) => (
        <View key={key} style={styles.section}>
          <AppText variant="title" accessibilityRole="header">
            {title}
          </AppText>
          <Component {...actions} />
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({ section: { gap: space.md } });
