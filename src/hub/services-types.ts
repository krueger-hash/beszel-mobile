/** Public types of the services part of the hub module. Names follow GLOSSARY.md. */

/** systemd's active state of a service. */
export type ServiceState =
  'active' | 'inactive' | 'failed' | 'activating' | 'deactivating' | 'reloading';

/** systemd's sub state, as far as the agent reports it. */
export type ServiceSubState = 'dead' | 'running' | 'exited' | 'failed' | 'unknown';

/** A systemd service on a system, as the agent last reported it (about every 10 minutes). */
export interface Service {
  /** The unit name without `.service`, such as `nginx`. Unique on its system. */
  name: string;
  systemId: string;
  state: ServiceState;
  subState: ServiceSubState;
  /** Average CPU use over the last report interval; null when not running. */
  cpuPercent: number | null;
  /** Highest CPU use in the last report interval; null when not running. */
  cpuPeakPercent: number | null;
  /** Null when not known, such as for a stopped service. */
  memoryBytes: number | null;
  memoryPeakBytes: number | null;
  /** When the agent reported this, in ms since the epoch. */
  updatedAt: number | null;
}

/** Enough to ask the hub about one service. */
export interface ServiceRef {
  systemId: string;
  name: string;
}

/**
 * What systemd reports about a service. Descriptions and paths can hold secrets: keep it in
 * memory only, never in storage or logs.
 */
export interface ServiceDetails {
  description: string | null;
  /** Such as `loaded` or `not-found`. */
  loadState: string | null;
  /** Whether it starts at boot, such as `enabled`. */
  unitFileState: string | null;
  unitFilePreset: string | null;
  /** The unit file, such as `/etc/systemd/system/backup-sync.service`. */
  unitFile: string | null;
  /** systemd's words, such as `failed`. */
  activeState: string | null;
  subState: string | null;
  /** How the last run ended, such as `success` or `exit-code`. */
  result: string | null;
  documentation: readonly string[];
  mainPid: number | null;
  /** The main process of the last start, when it is not `mainPid`. */
  execMainPid: number | null;
  tasks: number | null;
  /** Null without a limit. */
  tasksLimit: number | null;
  cpuTimeSeconds: number | null;
  memoryBytes: number | null;
  memoryPeakBytes: number | null;
  /** `unlimited` when systemd sets no limit; null when not reported. */
  memoryLimitBytes: number | 'unlimited' | null;
  restarts: number | null;
  /** Times in ms since the epoch. */
  activeSince: number | null;
  activeExitedAt: number | null;
  inactiveSince: number | null;
  wants: readonly string[];
  requires: readonly string[];
  requiredBy: readonly string[];
  conflicts: readonly string[];
  before: readonly string[];
  after: readonly string[];
  triggers: readonly string[];
  triggeredBy: readonly string[];
}

/**
 * A service's latest journal lines. Can hold secrets: keep them in memory only.
 * `available` is false when the agent cannot read the system journal.
 */
export type ServiceLogs =
  { available: true; text: string; olderOmitted: boolean } | { available: false };
