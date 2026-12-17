import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';

export default function SettingsScreen() {
  return (
    <Screen title="Settings">
      <AppText color="textMuted">Saved hubs, notifications and quiet hours will live here.</AppText>
    </Screen>
  );
}
