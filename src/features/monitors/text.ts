/** Every word of the network monitors screens, in one place for translation. */
import type { ActionProblem, ConnectionState, MonitorKind } from '@/hub';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const text = {
  title: 'Network monitors',
  sectionTitle: 'Network monitors',
  back: 'Back',
  loading: 'Loading network monitors',
  readOnlyNote: 'Monitors are added and changed on the web dashboard.',
  openHint: 'Opens the monitor with its charts',
  openSystemHint: 'Opens the system',
  unknownSystem: 'Unknown system',

  kind: {
    icmp: 'Ping (ICMP)',
    tcp: 'TCP',
    http: 'HTTP',
    https: 'HTTPS',
    dns: 'DNS',
  } satisfies Record<MonitorKind, string>,
  kindShort: {
    icmp: 'ICMP',
    tcp: 'TCP',
    http: 'HTTP',
    https: 'HTTPS',
    dns: 'DNS',
  } satisfies Record<MonitorKind, string>,

  status: {
    up: 'Up',
    upWith: (response: string) => `Up · ${response}`,
    down: 'Down: no answer',
    paused: 'Paused',
    pending: 'Waiting for the first result',
    systemUnknown: 'Not checked: its system is not on this hub',
    systemNotUp: {
      down: 'Not checked: the system is down',
      paused: 'Not checked: the system is paused',
      pending: 'Not checked: the system has not reported yet',
    },
  },

  rowLoss: (loss: string) => `${loss} loss`,
  certificate: {
    title: 'Certificate',
    expiresIn: (days: number) =>
      days === 0 ? 'Expires today' : `Expires in ${days} ${plural(days, 'day', 'days')}`,
    /** Whole days since expiry. */
    expired: (days: number) =>
      days === 0 ? 'Expired today' : `Expired ${days} ${plural(days, 'day', 'days')} ago`,
    expiresOn: (date: string) => `Expires on ${date}`,
    issuer: 'Issuer',
    unchecked: 'Not checked: any certificate is accepted',
  },

  facts: {
    system: 'System',
    target: 'Target',
    kind: 'Kind',
    port: 'Port',
    dnsServer: 'DNS server',
    interval: 'Checked every',
    intervalValue: (seconds: number) =>
      seconds % 60 === 0 && seconds >= 60
        ? `${seconds / 60} ${plural(seconds / 60, 'minute', 'minutes')}`
        : `${seconds} ${plural(seconds, 'second', 'seconds')}`,
    lastResult: 'Last result',
  },

  hour: {
    title: 'Last hour',
    average: 'Average',
    min: 'Fastest',
    max: 'Slowest',
    loss: 'Packet loss',
  },

  charts: {
    response: 'Response time',
    loss: 'Packet loss',
    average: 'Average',
    min: 'Fastest',
    max: 'Slowest',
    noData: 'No data for this time range',
    unavailable: "Can't load the charts",
    stale: (age: string) => `Couldn't update the charts. Showing data from ${age}.`,
    tryAgain: 'Try again',
  },

  empty: {
    title: 'No network monitors',
    message: 'Monitors added on the web dashboard show up here.',
  },
  gone: {
    title: 'This monitor is gone',
    message: 'It was deleted, or you no longer have access to its system.',
    action: 'Back',
  },
  goneBanner: 'This monitor was deleted. Showing its last values.',

  unreachable: {
    title: "Can't reach this hub",
    message: 'Check the address or your connection.',
  },

  staleReason: (connection: ConnectionState): string => {
    if (connection === 'connecting' || connection === 'reconnecting') {
      return 'Reconnecting to the hub.';
    }
    if (connection === 'signInRequired') return 'Sign in to the hub again to update.';
    if (connection === 'background') return 'Updates resume when the app is open.';
    return "Can't reach this hub.";
  },

  problem: (problem: ActionProblem): { title: string; message: string } => {
    switch (problem) {
      case 'forbidden':
      case 'notFound':
        return {
          title: "Can't show network monitors",
          message: 'Your account may not see them on this hub.',
        };
      case 'signInRequired':
        return { title: 'Sign in again', message: 'Sign in to the hub again to see monitors.' };
      case 'unreachable':
        return {
          title: "Can't reach this hub",
          message: 'Check the address or your connection.',
        };
      default:
        return { title: "Can't load network monitors", message: 'Try again in a moment.' };
    }
  },

  /** One line above saved monitors that could not be updated. */
  sectionProblem: (problem: ActionProblem): string => {
    switch (problem) {
      case 'forbidden':
      case 'notFound':
        return "Can't update monitors: your account may not see them. Showing saved values.";
      case 'signInRequired':
        return "Can't update monitors: sign in to the hub again. Showing saved values.";
      default:
        return "Can't update monitors right now. Showing saved values.";
    }
  },

  settingsTitle: 'Network monitors',
  settingsRow: 'All network monitors',
  settingsSubtitle: 'Response time, packet loss and certificates',
  settingsHint: 'Opens every network monitor of this hub',
} as const;
