import { ListRow } from '@/components/list-row';

import { openAllMonitors } from './open';
import { text } from './text';

/** The title of the settings section. */
export const monitorsSettingsTitle = text.settingsTitle;

/** The settings tab's way to every monitor of the hub, as the dashboard's menu has one. */
export function MonitorsSettingsSection() {
  return (
    <ListRow
      title={text.settingsRow}
      subtitle={text.settingsSubtitle}
      onPress={openAllMonitors}
      accessibilityHint={text.settingsHint}
    />
  );
}
