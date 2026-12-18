/** Every text of the system detail screen, in one place for translation. */
import type { ActionProblem } from '@/hub';

export const strings = {
  back: 'Back',
  loading: 'Loading',

  status: {
    up: (uptime: string | null) => (uptime ? `Up ${uptime}` : 'Up'),
    down: 'Down',
    paused: 'Paused',
    pending: 'Waiting for first data',
  },
  notice: {
    down: 'The hub has lost contact with this system. Charts show data up to then.',
    paused: 'Monitoring is paused. Resume to collect data again.',
    pending: 'The hub has not received data from this system yet.',
  },

  pause: {
    pauseLabel: (name: string) => `Pause monitoring of ${name}`,
    resumeLabel: (name: string) => `Resume monitoring of ${name}`,
    confirmTitle: (name: string) => `Pause ${name}?`,
    confirmMessage: 'The hub stops collecting data from this system until you resume it.',
    confirm: 'Pause',
    cancel: 'Cancel',
    failed: (action: 'pause' | 'resume', problem: ActionProblem) => {
      const what =
        action === 'pause' ? "Couldn't pause this system." : "Couldn't resume this system.";
      switch (problem) {
        case 'forbidden':
        case 'notFound':
          return `${what} Your account may not change it.`;
        case 'unreachable':
          return `${what} Check your connection and try again.`;
        case 'signInRequired':
          return `${what} Sign in to the hub again.`;
        default:
          return `${what} Try again.`;
      }
    },
  },

  rings: { cpu: 'CPU', memory: 'Memory', disk: 'Disk' },

  stale: {
    unreachable: "Can't reach this hub.",
    reconnecting: 'Reconnecting to the hub.',
    polling: 'Live updates are unavailable. Updating every so often.',
    signInRequired: 'Sign in to the hub again to update.',
    background: 'Updates resume when the app is open.',
  },

  removed: {
    title: 'This system is gone',
    message: 'It was removed from the hub, or you no longer have access to it.',
    action: 'Back to systems',
  },

  charts: {
    noData: 'No data for this time range',
    noDataMessage: 'The hub has no records for this system in this time range.',
    failed: "Can't load the charts",
    failedMessage: 'The hub refused the chart data. Try again later.',
    liveNeedsUp: 'The 1 minute range needs the system to be up',
    liveNeedsConnection: 'The 1 minute range needs a live connection to the hub',
    liveNeedsUpMessage: 'Pick a longer time range to see its history.',
    savedNothing: 'No saved charts for this time range',
    savedNothingMessage: 'Charts load once the hub can be reached.',
    retry: 'Try again',

    cpu: 'CPU',
    cpuViews: { total: 'Total', states: 'States', cores: 'Cores' },
    cpuStates: {
      user: 'User',
      system: 'System',
      ioWait: 'I/O wait',
      steal: 'Steal',
      other: 'Other',
    },
    core: (index: number) => `Core ${index}`,
    memory: 'Memory',
    memoryUsed: 'Used',
    memoryCache: 'Cache and buffers',
    zfsArc: 'ZFS ARC',
    swap: 'Swap',
    swapUsed: 'Used',
    disk: 'Disk',
    diskUsed: 'Used',
    diskIo: 'Disk I/O',
    read: 'Read',
    write: 'Write',
    extraDisk: (name: string) => name,
    extraDiskIo: (name: string) => `${name} I/O`,
    network: 'Network',
    sent: 'Sent',
    received: 'Received',
    temperatures: 'Temperatures',
    fans: 'Fans',
    rpm: (value: string) => `${value} RPM`,
    load: 'Load average',
    load1: '1 min',
    load5: '5 min',
    load15: '15 min',
    battery: 'Battery',
    charge: 'Charge',
    gpu: (name: string) => `${name} usage`,
    gpuMemory: (name: string) => `${name} memory`,
    gpuPower: 'GPU power',
    watts: (value: string) => `${value} W`,
    usage: 'Usage',
    containerCpu: 'Container CPU',
    containerMemory: 'Container memory',
    containerNetwork: 'Container network',
    valueOf: (used: string, total: string) => `${used} of ${total}`,
  },

  facts: {
    title: 'System',
    hostname: 'Host name',
    address: 'Address',
    os: 'Operating system',
    kernel: 'Kernel',
    cpu: 'CPU',
    cores: (cores: number | null, threads: number | null) =>
      [cores ? `${cores} cores` : null, threads ? `${threads} threads` : null]
        .filter(Boolean)
        .join(', '),
    agent: 'Agent version',
    uptime: 'Uptime',
  },
  osNames: { linux: 'Linux', darwin: 'macOS', windows: 'Windows', freebsd: 'FreeBSD' },
} as const;
