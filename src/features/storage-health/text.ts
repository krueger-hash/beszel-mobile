/** Every text of disks and storage pools, in one place for translation. */
import type { ConnectionState, DiskStatus, PoolHealth } from '@/hub';

export const text = {
  back: 'Back',
  loading: 'Loading',

  disks: 'Disks',
  pools: 'Storage pools',
  openDiskHint: 'Opens the disk',
  openPoolHint: 'Opens the storage pool',
  openSystemHint: 'Opens the system',
  unknownSystem: 'Unknown system',

  diskStatus: {
    passed: 'Passed',
    warning: 'Warning',
    failed: 'Failed',
    unknown: 'Status unknown',
  } satisfies Record<DiskStatus, string>,
  poolHealth: {
    online: 'Online',
    degraded: 'Degraded',
    faulted: 'Faulted',
    offline: 'Offline',
    unavailable: 'Unavailable',
    removed: 'Removed',
    suspended: 'Suspended',
    unknown: 'Health unknown',
  } satisfies Record<PoolHealth, string>,
  onlineWithErrors: 'Online, with device errors',
  poolKind: { zfs: 'ZFS', btrfs: 'Btrfs' },

  usedOf: (usedOfTotal: string) => `${usedOfTotal} used`,
  raw: 'raw',
  rawNote: 'Physical device space. The usable capacity is unknown.',
  scrubShort: (state: string) => `Scrub ${state.toLowerCase()}`,

  spokenDisk: (name: string, status: string, details: string) =>
    [name, status, details].filter(Boolean).join(', '),
  spokenPool: (name: string, health: string, details: string) =>
    [name, health, details].filter(Boolean).join(', '),

  facts: {
    system: 'System',
    model: 'Model',
    serial: 'Serial number',
    firmware: 'Firmware',
    capacity: 'Capacity',
    temperature: 'Temperature',
    powerOn: 'Power on',
    powerCycles: 'Power cycles',
    type: 'Type',
    updated: 'Updated',
    size: 'Size',
    used: 'Used',
    free: 'Free',
    poolType: 'Type',
  },
  powerOn: (hours: string, days: string) => `${hours} h (${days})`,
  days: (days: number, formatted: string) => (days === 1 ? '1 day' : `${formatted} days`),

  diskFacts: 'Disk',
  poolFacts: 'Pool',
  selfTest: 'S.M.A.R.T. self-assessment',
  failingAttributes: (names: string) => `Failing attributes: ${names}`,
  attributes: 'Attributes',
  noAttributes: 'This disk reports no S.M.A.R.T. attributes.',
  attribute: {
    normalized: 'Normalized',
    worst: 'Worst',
    threshold: 'Threshold',
    failing: (when: string) => `Failing: ${when}`,
    id: (id: number) => `ID ${id}`,
  },

  health: 'Health',
  statusMessage: 'What ZFS says',
  scrub: 'Scrub',
  scrubNone: 'No scrub has run.',
  scrubErrors: (count: string) => `${count} errors`,
  devices: 'Devices',
  datasets: 'Datasets',
  deviceErrors: (read: string, write: string, checksum: string) =>
    `Errors: ${read} read, ${write} write, ${checksum} checksum`,
  noErrors: 'No errors',
  datasetUsage: (used: string, available: string) => `${used} used, ${available} available`,
  noDetails: 'The hub has no details for this pool yet.',

  diskGoneTitle: 'This disk is gone',
  diskGoneMessage: 'The system no longer reports it, or you no longer have access to it.',
  poolGoneTitle: 'This storage pool is gone',
  poolGoneMessage: 'The system no longer reports it, or you no longer have access to it.',
  backToSystem: 'Back to the system',
  failedTitle: "Can't load this data",
  failedMessage: 'The hub refused it. Try again later.',
  unreachableTitle: "Can't reach this hub",
  unreachableMessage: 'This loads once the hub can be reached.',

  staleReason: (connection: ConnectionState) => {
    switch (connection) {
      case 'connecting':
      case 'reconnecting':
        return 'Connecting to the hub.';
      case 'signInRequired':
        return 'Sign in to the hub again to update.';
      case 'background':
        return 'Updates resume when the app is open.';
      default:
        return "Can't reach this hub.";
    }
  },
} as const;
