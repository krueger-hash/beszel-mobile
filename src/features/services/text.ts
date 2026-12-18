/**
 * Every word the services feature shows or speaks, in one place for translation.
 * Service names and systemd's own words (`exit-code`, `enabled`) are shown as they come.
 */
import type { DetailProblem, ServiceState, ServiceSubState } from '@/hub';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const text = {
  title: 'Services',
  sectionHint: 'Opens the list of services',
  summary: (total: number) => `${total} systemd ${plural(total, 'service', 'services')}`,
  failedCount: (n: number) => `${n} failed`,
  noneFailed: 'None failed',
  moreFailed: (n: number) => `and ${n} more`,
  updatedEvery: 'The agent reports services every 10 minutes.',
  searchPlaceholder: 'Search name or state',

  state: {
    active: 'Active',
    inactive: 'Inactive',
    failed: 'Failed',
    activating: 'Starting',
    deactivating: 'Stopping',
    reloading: 'Reloading',
  } satisfies Record<ServiceState, string>,
  subState: {
    dead: 'not running',
    running: 'running',
    exited: 'exited',
    failed: 'failed',
    unknown: 'unknown',
  } satisfies Record<ServiceSubState, string>,
  metric: { cpu: 'CPU', memory: 'Memory' },
  spokenRow: (name: string, state: string, values: string) =>
    values ? `${name}, ${state}. ${values}` : `${name}, ${state}`,
  spokenValues: (cpu: string | null, memory: string | null) =>
    [cpu ? `CPU ${cpu}` : null, memory ? `memory ${memory}` : null].filter(Boolean).join(', '),
  openHint: 'Opens the service',

  // States
  loading: 'Loading services',
  emptyTitle: 'No services',
  emptyMessage: 'This system reports no systemd services.',
  noMatchTitle: 'No matches',
  noMatchMessage: (query: string) => `No service matches “${query}”.`,
  clearSearch: 'Clear search',
  noSystemTitle: 'System not found',
  noSystemMessage: 'This system is no longer on the hub, or you no longer see it.',
  staleReason: "Can't load fresh data.",

  // Detail
  back: 'Back',
  tabs: { info: 'Info', logs: 'Logs' },
  tabsSpoken: { info: 'Service details', logs: 'Logs' },
  goneTitle: 'Service gone',
  goneMessage: 'The system no longer reports this service.',
  goneBanner: 'This service is no longer reported. Showing what was known last.',
  backToList: 'All services',
  reportedAs: (state: string) => `Last reported: ${state}`,
  sections: {
    overview: 'Overview',
    runtime: 'Runtime',
    lifecycle: 'Lifecycle',
    relationships: 'Relationships',
  },
  fields: {
    system: 'System',
    description: 'Description',
    loadState: 'Load state',
    bootState: 'Starts at boot',
    preset: (preset: string) => `preset: ${preset}`,
    unitFile: 'Unit file',
    activeState: 'Active state',
    result: 'Result of last run',
    documentation: 'Documentation',
    mainPid: 'Main PID',
    execMainPid: 'Last main PID',
    tasks: 'Tasks',
    tasksOf: (tasks: string, limit: string) => `${tasks} (limit ${limit})`,
    cpuTime: 'CPU time',
    memory: 'Memory',
    memoryPeak: 'Memory peak',
    memoryLimit: 'Memory limit',
    unlimited: 'Unlimited',
    restarts: 'Restarts',
    activeSince: 'Became active',
    activeExitedAt: 'Stopped being active',
    inactiveSince: 'Became inactive',
    wants: 'Wants',
    requires: 'Requires',
    requiredBy: 'Required by',
    conflicts: 'Conflicts with',
    before: 'Starts before',
    after: 'Starts after',
    triggers: 'Triggers',
    triggeredBy: 'Triggered by',
  },
  secretNote: 'Details and logs come straight from the agent and are not saved on this phone.',

  logs: {
    refresh: 'Refresh',
    refreshing: 'Refreshing',
    jumpToEnd: 'Jump to end',
    empty: 'No journal lines for this service.',
    unavailableTitle: 'Logs are not available',
    unavailableMessage:
      "This system's agent can't read the system journal, or is too old to send it. Logs show once the agent has journal access.",
    olderOmitted: 'Older output was left out. Only the latest output is shown.',
    refreshFailed: (what: string) => `Couldn't refresh: ${what}. Showing the logs from before.`,
    lines: (n: number) => `${n} ${plural(n, 'line', 'lines')}`,
  },

  detailLoading: 'Loading',
  problem(problem: DetailProblem): { title: string; message: string } {
    switch (problem) {
      case 'detailsUnavailable':
        return {
          title: 'Not available',
          message:
            'This hub does not answer requests for service details. It may be too old, or something between you and the hub blocks them.',
        };
      case 'agentFailed':
        return {
          title: "The agent didn't answer",
          message: 'Its system may be down, or the agent cannot reach systemd. Try again later.',
        };
      case 'unreachable':
        return { title: "Can't reach this hub", message: 'Check the address or your connection.' };
      case 'signInRequired':
        return { title: 'Sign in again', message: 'Sign in again in Settings to see this.' };
      case 'notFound':
      case 'forbidden':
        return {
          title: 'Not available',
          message:
            'The hub does not show this to your account, or the service is no longer reported.',
        };
      default:
        return { title: 'Something went wrong', message: 'Try again in a moment.' };
    }
  },
} as const;
