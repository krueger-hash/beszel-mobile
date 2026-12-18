/** Every word of the settings tab, in one place for translation. */
export const text = {
  title: 'Settings',

  hubsTitle: 'Hubs',
  addHub: 'Add a hub',
  inUse: 'In use',
  useHub: 'Use this hub',
  useHubLabel: (hub: string) => `Use ${hub}`,
  signInAgain: 'Sign in again',
  signInAgainLabel: (hub: string) => `Sign in again to ${hub}`,
  remove: 'Remove',
  removeLabel: (hub: string) => `Remove ${hub}`,
  version: (version: string) => `Beszel ${version}`,
  versionUnknown: 'Beszel version unknown',
  insecure: 'http: not encrypted',
  signInExpired: 'Sign-in expired',
  readonly: 'Read only',

  removeTitle: (hub: string) => `Remove ${hub}?`,
  removeMessage:
    'The app forgets this hub, your sign-in and its saved data. Nothing changes on the hub itself.',
  removeConfirm: 'Remove',
  cancel: 'Cancel',

  aboutTitle: 'About',
  appVersion: 'App version',
} as const;
