/** Every word the systems screen shows, in one place for translation. */
import { formatDuration, formatNumber } from '@/components/format';

const plural = (count: number, one: string, other: string) =>
  `${formatNumber(count)} ${count === 1 ? one : other}`;

export const text = {
  title: 'Systems',
  hubSwitcherLabel: (hub: string) => `Hub ${hub}`,
  hubSwitcherHint: 'Shows your saved hubs',
  hubMenuTitle: 'Hubs',
  hubMenuClose: 'Close',
  addHub: 'Add a hub',
  signInExpiredShort: 'Sign-in expired',
  legend: { cpu: 'CPU', memory: 'Memory', disk: 'Disk' },
  legendLabel: 'Rings show CPU, memory and disk, outside in',
  search: 'Search systems',
  layoutCards: 'Show as ring cards',
  layoutList: 'Show as compact list',

  status: {
    down: 'Down',
    downFor: (seconds: number) => `Down for ${formatDuration(seconds)}`,
    paused: 'Paused',
    pending: 'Pending',
    alerts: (count: number) => plural(count, 'active alert', 'active alerts'),
    containers: (running: number) => plural(running, 'container', 'containers'),
    containersWithIssues: (running: number, issues: number) =>
      `${plural(running, 'container', 'containers')}, ${formatNumber(issues)} with problems`,
    upFor: (duration: string) => `Up ${duration}`,
    up: 'Up',
  },

  notice: {
    updating: 'Updating…',
    reconnecting: 'Reconnecting…',
    polling: 'Live updates are not getting through. Reloading every so often.',
    updatedAgo: (ago: string) => `Updated ${ago}`,
    unreachable: "Can't reach this hub.",
    signInRequired: 'Your sign-in to this hub has expired.',
    signInAgain: 'Sign in again',
    savedDataFrom: (ago: string) => `Saved data from ${ago}`,
  },

  empty: {
    noSystemsTitle: 'No systems yet',
    noSystemsMessage: 'Systems you add to this hub in the Beszel web dashboard show up here.',
    noResultsTitle: 'No matching systems',
    noResultsMessage: (query: string) => `No system name contains “${query}”.`,
    clearSearch: 'Show all systems',
    unreachableTitle: "Can't reach this hub",
    unreachableMessage: 'Check the address or your connection.',
  },
} as const;
