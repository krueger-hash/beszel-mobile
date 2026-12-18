/**
 * Every word the containers feature shows or speaks, in one place for translation.
 * Docker's own status words (`Up 3 days`) and values from the hub are shown as they come.
 */
import type { ContainerDetailProblem, ContainerHealth, ContainerState } from '@/hub';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const text = {
  title: 'Containers',
  searchPlaceholder: 'Search name, image or system',
  searchPlaceholderStacks: 'Search name, image, system or stack',

  summary(total: number, systems: number): string {
    return `${total} ${plural(total, 'container', 'containers')} on ${systems} ${plural(systems, 'system', 'systems')}`;
  },
  unhealthyCount: (n: number) => `${n} unhealthy`,
  savedPartial: (shown: number, total: number) =>
    `Saved data keeps ${shown} of ${total} containers: those with problems first, then the most recently seen.`,

  sortLabel: 'Sort by',
  sort: { name: 'Name', cpu: 'CPU', memory: 'Memory', network: 'Network' },
  sortSpoken: {
    name: 'Sort by name',
    cpu: 'Sort by CPU',
    memory: 'Sort by memory',
    network: 'Sort by network',
  },
  groupLabel: 'Group',
  group: { none: 'No groups', system: 'By system', stack: 'By stack' },
  groupSpoken: {
    none: 'Do not group',
    system: 'Group by system',
    stack: 'Group by stack',
  },
  groupCount: (n: number) => `${n} ${plural(n, 'container', 'containers')}`,
  noStack: 'No stack',
  unknownSystem: 'Unknown system',

  health: {
    none: null,
    starting: 'Health check starting',
    healthy: 'Healthy',
    unhealthy: 'Unhealthy',
  } satisfies Record<ContainerHealth, string | null>,
  state: {
    running: 'Running',
    paused: 'Paused in Docker',
    restarting: 'Restarting',
    exited: 'Stopped',
    created: 'Created, not started',
    dead: 'Dead',
    removing: 'Being removed',
    unknown: 'Status unknown',
  } satisfies Record<ContainerState, string>,
  systemNotUp: {
    down: (system: string) => `${system} is down`,
    paused: (system: string) => `${system} is paused`,
    pending: (system: string) => `${system} has not reported yet`,
  },
  updateAvailable: 'Image update available',

  metric: { cpu: 'CPU', memory: 'Memory', network: 'Network' },
  spokenRow(parts: { name: string; status: string; system: string; values: string }): string {
    return `${parts.name}, ${parts.status}, on ${parts.system}. ${parts.values}`;
  },
  spokenValues: (cpu: string, memory: string, network: string) =>
    `CPU ${cpu}, memory ${memory}, network ${network}`,
  openHint: 'Opens the container',
  savedValues: 'saved data, not live',

  // States
  loading: 'Loading containers',
  noHubTitle: 'No hub yet',
  noHubMessage: 'Sign in to a hub to see its containers.',
  emptyTitle: 'No containers',
  emptyMessage: 'No system on this hub reports a running Docker or Podman container.',
  noMatchTitle: 'No matches',
  noMatchMessage: (query: string) => `No container, image, system or stack matches “${query}”.`,
  clearSearch: 'Clear search',
  unreachableTitle: "Can't reach this hub",
  unreachableMessage: 'Check the address or your connection.',
  signInTitle: 'Sign in again',
  signInMessage: 'The hub no longer accepts the saved sign-in. Sign in again in Settings.',
  loadFailedTitle: "Can't load containers",
  loadFailedMessage: 'The hub refused the request. Try again later.',
  staleReason: {
    connecting: 'Connecting to the hub.',
    unreachable: "Can't reach this hub.",
    signInRequired: 'Sign in again to load fresh data.',
    other: 'Loading fresh data.',
  },

  // Detail
  back: 'Back',
  detailTabs: { charts: 'Charts', info: 'Info', logs: 'Logs' },
  detailTabsSpoken: { charts: 'Charts', info: 'Container info', logs: 'Logs' },
  goneTitle: 'Container gone',
  goneMessage: 'This container stopped or was removed. It is no longer reported by its system.',
  goneBanner: 'This container is no longer reported. Showing what was known last.',
  backToList: 'All containers',
  facts: {
    system: 'System',
    image: 'Image',
    ports: 'Ports',
    stack: 'Stack',
    id: 'ID',
  },
  openSystemHint: 'Opens the system',
  chartsUnavailable: "Can't load the charts",
  noChartData: 'No data for this time range',
  chartsStale: (age: string) => `Couldn't update the charts. They show data from ${age}.`,
  sent: 'Sent',
  received: 'Received',

  info: {
    overview: 'Overview',
    fullId: 'Full ID',
    created: 'Created',
    started: 'Started',
    state: 'State',
    exitCode: 'Exit code',
    restarts: 'Restarts',
    oomKilled: 'Stopped for lack of memory',
    yes: 'Yes',
    health: 'Health check',
    failingStreak: 'Failed checks in a row',
    command: 'Command',
    workingDir: 'Working directory',
    user: 'User',
    hostname: 'Hostname',
    restartPolicy: 'Restart policy',
    networkMode: 'Network mode',
    ports: 'Ports',
    notPublished: 'not published',
    networks: 'Networks',
    noAddress: 'no address',
    mounts: 'Mounts',
    readOnly: 'read only',
    environment: 'Environment',
    environmentNote: 'Values can be secret. Tap one to show it.',
    labelsNote: 'Labels can hold secrets too. Tap one to show it.',
    commandNote: 'Commands can hold secrets. Tap to show it.',
    hiddenValue: 'Hidden',
    showValue: (name: string) => `Show the value of ${name}`,
    hideValue: (name: string) => `Hide the value of ${name}`,
    labels: 'Labels',
  },

  logs: {
    title: 'Logs',
    refresh: 'Refresh',
    refreshing: 'Refreshing',
    jumpToEnd: 'Jump to end',
    empty: 'No log lines yet.',
    olderOmitted: 'Older output was left out. Only the latest output is shown.',
    refreshFailed: (what: string) => `Couldn't refresh: ${what}. Showing the logs from before.`,
    lines: (n: number) => `${n} ${plural(n, 'line', 'lines')}`,
  },

  detailLoading: 'Loading',
  tryAgain: 'Try again',
  detailProblem(problem: ContainerDetailProblem): { title: string; message: string } {
    switch (problem) {
      case 'detailsUnavailable':
        return {
          title: 'Container details are not available',
          message:
            'This hub does not answer requests for container info and logs. Container details may be turned off on the hub (CONTAINER_DETAILS=false), or something between you and the hub blocks them.',
        };
      case 'agentFailed':
        return {
          title: "The agent didn't answer",
          message: 'The container may have stopped, or its system is down. Try again later.',
        };
      case 'unreachable':
        return { title: "Can't reach this hub", message: 'Check the address or your connection.' };
      case 'signInRequired':
        return { title: 'Sign in again', message: 'Sign in again in Settings to see this.' };
      case 'notFound':
      case 'forbidden':
        return {
          title: 'Not available',
          message: 'The hub does not show this to your account, or the system was removed.',
        };
      default:
        return { title: 'Something went wrong', message: 'Try again in a moment.' };
    }
  },
} as const;
