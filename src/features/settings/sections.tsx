/**
 * The sections of the settings tab, in order. A feature adds its settings by adding an
 * entry here, such as notifications or quiet hours.
 */
import Constants from 'expo-constants';
import type { ComponentType } from 'react';

import { ListRow } from '@/components/list-row';
import {
  MonitorsSettingsSection,
  monitorsSettingsTitle,
} from '@/features/monitors/settings-section';

import { HubsSection } from './hubs-section';
import { text } from './text';

/** Navigation the settings tab offers its sections. */
export interface SettingsActions {
  addHub(): void;
  signInAgain(hubId: string): void;
}

export interface SettingsSection {
  key: string;
  title: string;
  Component: ComponentType<SettingsActions>;
}

function AboutSection() {
  return <ListRow title={text.appVersion} detail={Constants.expoConfig?.version ?? '–'} />;
}

export const settingsSections: readonly SettingsSection[] = [
  { key: 'hubs', title: text.hubsTitle, Component: HubsSection },
  { key: 'monitors', title: monitorsSettingsTitle, Component: MonitorsSettingsSection },
  { key: 'about', title: text.aboutTitle, Component: AboutSection },
];
