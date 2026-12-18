/** Public types of the containers part of the hub module. Names follow GLOSSARY.md. */
import type { ActionProblem } from './types';

/** The result of a container's own health check. `none` when it has no health check. */
export type ContainerHealth = 'none' | 'starting' | 'healthy' | 'unhealthy';

/** What Docker or Podman says the container is doing, read from its status words. */
export type ContainerState =
  'running' | 'paused' | 'restarting' | 'exited' | 'created' | 'dead' | 'removing' | 'unknown';

export interface Container {
  /** Docker's short id; unique on a hub. */
  id: string;
  systemId: string;
  name: string;
  image: string;
  /** Published ports as the agent reports them, such as `80, 443`. Null when none. */
  ports: string | null;
  /** The stack the container belongs to. Released hubs (0.21.2) do not send it. */
  stack: string | null;
  /** Docker's own status words, such as `Up 3 days (healthy)`. Not translated. */
  status: string;
  state: ContainerState;
  health: ContainerHealth;
  cpuPercent: number | null;
  memoryBytes: number | null;
  /** Network traffic, sent plus received. */
  networkBytesPerSecond: number | null;
  /** A newer image is available. */
  updateAvailable: boolean;
  /** When the hub last heard of this container from its agent, in ms since the epoch. */
  updatedAt: number | null;
}

export interface ContainersStatus {
  /** Containers came from the hub in this session, not only from saved data. */
  loaded: boolean;
  /** When the containers were last confirmed by the hub, in ms since the epoch. */
  dataTime: number | null;
  /** Why the last load failed, if it did. */
  problem: ActionProblem | null;
  /**
   * While showing saved data that left containers out to stay small: how many containers
   * there were. Null when nothing was left out, and once fresh data arrives.
   */
  savedTotal: number | null;
}

/** A container's latest log lines. Can hold secrets: keep them in memory only. */
export interface ContainerLogs {
  text: string;
  /** The output was longer than the app keeps; only its end is here. */
  olderOmitted: boolean;
}

/** Enough to ask the hub about one container. */
export interface ContainerRef {
  id: string;
  systemId: string;
  name: string;
}

/**
 * - `detailsUnavailable`: the details routes answered as if they do not exist; the hub has
 *   container details turned off (`CONTAINER_DETAILS=false`), or a proxy blocks them
 * - `agentFailed`: the hub could not get an answer from the agent, for example because the
 *   container stopped or the system is down
 */
export type ContainerDetailProblem = ActionProblem | 'detailsUnavailable' | 'agentFailed';

export type ContainerDetailResult<T> =
  { ok: true; data: T } | { ok: false; problem: ContainerDetailProblem };

export interface NamedValue {
  name: string;
  value: string;
}

/**
 * What Docker reports about a container. Can hold secrets: keep it in memory only, never in
 * storage or logs.
 */
export interface ContainerInfo {
  fullId: string | null;
  createdAt: number | null;
  startedAt: number | null;
  /** Docker's state word, such as `running`. */
  state: string | null;
  exitCode: number | null;
  restartCount: number | null;
  oomKilled: boolean;
  /** Docker's health word, such as `healthy`; null without a health check. */
  healthStatus: string | null;
  failingStreak: number | null;
  command: string | null;
  workingDir: string | null;
  user: string | null;
  hostname: string | null;
  restartPolicy: string | null;
  networkMode: string | null;
  /** Released agents remove these before sending; older or custom ones may not. */
  environment: readonly NamedValue[];
  labels: readonly NamedValue[];
  ports: readonly { container: string; host: string | null }[];
  networks: readonly { name: string; ipAddress: string | null }[];
  mounts: readonly {
    type: string | null;
    source: string | null;
    destination: string;
    readOnly: boolean;
  }[];
}

/** Ranges with stored container history. The 1 minute range is live only and not offered. */
export type ContainerHistoryRange = '1h' | '12h' | '24h' | '1w' | '30d';

export interface ContainerHistory {
  /** Record times in ms since the epoch, ascending. */
  times: number[];
  /** One value per time; null where the container was missing from the record. */
  cpuPercent: (number | null)[];
  memoryBytes: (number | null)[];
  sentBytesPerSecond: (number | null)[];
  receivedBytesPerSecond: (number | null)[];
  /** When the history was loaded, in ms since the epoch: the end of its time axis. */
  loadedAt: number;
}
