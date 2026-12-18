/**
 * Terse container records and their mapping to named values.
 * Field meanings: Beszel `internal/site/src/types.d.ts` at 0.21.2; `stack` only on newer hubs.
 */
import type {
  Container,
  ContainerHealth,
  ContainerHistory,
  ContainerInfo,
  ContainerLogs,
  ContainerState,
  NamedValue,
} from './containers-types';

/** Fields requested for containers, as the web dashboard does. Unknown fields are ignored. */
export const CONTAINER_FIELDS =
  'id,system,name,image,ports,stack,status,health,cpu,memory,net,updatable,updated';

export interface ContainerRecord {
  id: string;
  system: string;
  name: string;
  image?: string;
  ports?: string;
  /** Not sent by released hubs (0.21.2). */
  stack?: string;
  status?: string;
  /** 0 none, 1 starting, 2 healthy, 3 unhealthy */
  health?: number;
  cpu?: number;
  /** Memory in MB. */
  memory?: number;
  /** Network bytes per second, sent plus received. */
  net?: number;
  updatable?: boolean;
  /** ms since the epoch */
  updated?: number;
}

/** One container in a container_stats record. */
export interface ContainerStatRecord {
  n: string;
  c?: number;
  /** Memory in MB. */
  m?: number;
  /** @deprecated network sent in MB/s; `b` holds bytes */
  ns?: number;
  /** @deprecated network received in MB/s; `b` holds bytes */
  nr?: number;
  /** Bytes per second, [sent, received]. */
  b?: [number, number];
}

export interface ContainerStatsRecord {
  created: string | number;
  stats?: ContainerStatRecord[] | null;
}

const MEGABYTE = 1024 * 1024;
const HEALTH: readonly ContainerHealth[] = ['none', 'starting', 'healthy', 'unhealthy'];

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isContainerRecord(value: unknown): value is ContainerRecord {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.system === 'string' &&
    typeof v.name === 'string'
  );
}

/** Reads Docker's status words, such as `Up 3 hours (Paused)` or `Exited (0) 2 min ago`. */
export function stateFromStatus(status: string): ContainerState {
  const s = status.trim().toLowerCase();
  if (s.startsWith('up')) return s.includes('(paused)') ? 'paused' : 'running';
  if (s.startsWith('restarting')) return 'restarting';
  if (s.startsWith('exited')) return 'exited';
  if (s.startsWith('created')) return 'created';
  if (s.startsWith('dead')) return 'dead';
  if (s.startsWith('removal')) return 'removing';
  if (s === 'running') return 'running';
  return 'unknown';
}

export function toContainer(record: ContainerRecord): Container {
  const status = str(record.status) ?? '';
  const memoryMb = num(record.memory);
  const updated = num(record.updated);
  return {
    id: record.id,
    systemId: record.system,
    name: record.name,
    image: str(record.image) ?? '',
    ports: str(record.ports),
    stack: str(record.stack),
    status,
    state: stateFromStatus(status),
    health: HEALTH[num(record.health) ?? 0] ?? 'none',
    cpuPercent: num(record.cpu),
    memoryBytes: memoryMb === null ? null : memoryMb * MEGABYTE,
    networkBytesPerSecond: num(record.net),
    updateAvailable: record.updatable === true,
    updatedAt: updated !== null && updated > 0 ? updated : null,
  };
}

/** A container value as saved earlier; guards against old or damaged saved data. */
export function isContainer(value: unknown): value is Container {
  const v = obj(value);
  return (
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.systemId === 'string' &&
    typeof v.name === 'string' &&
    typeof v.status === 'string' &&
    typeof v.health === 'string'
  );
}

/**
 * Agents report a container until it stops; the hub keeps its record for ten minutes more.
 * Like the web dashboard, keep only containers reported within this time of the newest one
 * of the same system.
 */
export const STALE_AFTER_MS = 70_000;

export function dropStale(containers: readonly Container[]): Container[] {
  const newest = new Map<string, number>();
  for (const c of containers) {
    if (c.updatedAt !== null && c.updatedAt > (newest.get(c.systemId) ?? 0)) {
      newest.set(c.systemId, c.updatedAt);
    }
  }
  return containers.filter((c) => {
    const top = newest.get(c.systemId);
    return c.updatedAt === null || top === undefined || top - c.updatedAt < STALE_AFTER_MS;
  });
}

// --- Info ---

function time(value: unknown): number | null {
  const text = str(value);
  if (!text || text.startsWith('0001-')) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function words(value: unknown): string | null {
  if (Array.isArray(value)) {
    const parts = value.filter((v): v is string => typeof v === 'string');
    return parts.length > 0 ? parts.join(' ') : null;
  }
  return str(value);
}

function namedValues(value: unknown): NamedValue[] {
  const o = obj(value);
  if (!o) return [];
  return Object.entries(o)
    .filter(([, v]) => typeof v === 'string')
    .map(([name, v]) => ({ name, value: v as string }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function environment(value: unknown): NamedValue[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((entry) => {
      const at = entry.indexOf('=');
      return at < 0
        ? { name: entry, value: '' }
        : { name: entry.slice(0, at), value: entry.slice(at + 1) };
    });
}

/**
 * Turns the agent's `docker inspect` JSON into named values. Returns null when it is not
 * JSON. The text may contain secrets: never log it.
 */
export function parseContainerInfo(text: string): ContainerInfo | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const root = obj(parsed);
  if (!root) return null;
  const state = obj(root.State) ?? {};
  const health = obj(state.Health);
  const config = obj(root.Config) ?? {};
  const host = obj(root.HostConfig) ?? {};
  const network = obj(root.NetworkSettings) ?? {};
  const restart = obj(host.RestartPolicy);

  const command = [words(root.Path), words(root.Args)].filter(Boolean).join(' ');
  const ports: { container: string; host: string | null }[] = [];
  for (const [container, bindings] of Object.entries(obj(network.Ports) ?? {})) {
    const hosts = Array.isArray(bindings)
      ? bindings
          .map((b) => obj(b))
          .filter((b): b is Record<string, unknown> => b !== null)
          .map((b) => [str(b.HostIp), str(b.HostPort)].filter(Boolean).join(':'))
          .filter((h) => h !== '')
      : [];
    ports.push({ container, host: hosts.length > 0 ? hosts.join(', ') : null });
  }
  const networks = Object.entries(obj(network.Networks) ?? {}).map(([name, n]) => ({
    name,
    ipAddress: str(obj(n)?.IPAddress),
  }));
  const mounts: ContainerInfo['mounts'] = Array.isArray(root.Mounts)
    ? root.Mounts.map((m) => obj(m))
        .filter((m): m is Record<string, unknown> => m !== null && str(m.Destination) !== null)
        .map((m) => ({
          type: str(m.Type),
          source: str(m.Source) ?? str(m.Name),
          destination: str(m.Destination)!,
          readOnly: m.RW === false,
        }))
    : [];

  return {
    fullId: str(root.Id),
    createdAt: time(root.Created),
    startedAt: time(state.StartedAt),
    state: str(state.Status),
    exitCode: num(state.ExitCode),
    restartCount: num(root.RestartCount),
    oomKilled: state.OOMKilled === true,
    healthStatus: str(health?.Status),
    failingStreak: num(health?.FailingStreak),
    command: command === '' ? null : command,
    workingDir: str(config.WorkingDir),
    user: str(config.User),
    hostname: str(config.Hostname),
    restartPolicy: str(restart?.Name),
    networkMode: str(host.NetworkMode),
    environment: environment(config.Env),
    labels: namedValues(config.Labels),
    ports,
    networks,
    mounts,
  };
}

// --- Logs ---

const TERMINAL_CODES = new RegExp(
  [
    '\\u001b\\[[0-?]*[ -/]*[@-~]', // CSI: colours, cursor moves
    '\\u001b\\][^\\u0007\\u001b]*(?:\\u0007|\\u001b\\\\)', // OSC: titles, links
    '\\u001b[@-Z\\\\-_]', // other two-byte escapes
    '\\u009b[0-?]*[ -/]*[@-~]', // 8-bit CSI
    '[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]', // stray control characters
  ].join('|'),
  'g',
);

/** Longest log text kept, from the end: enough for the agent's tail, cheap to show. */
export const MAX_LOG_CHARS = 512 * 1024;

/** Removes terminal colour codes and other control characters; keeps line breaks and tabs. */
export function stripTerminalCodes(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(TERMINAL_CODES, '');
}

/** Strips terminal codes and keeps at most the last MAX_LOG_CHARS, from a line start. */
export function cleanLogs(text: string): ContainerLogs {
  const clean = stripTerminalCodes(text);
  if (clean.length <= MAX_LOG_CHARS) return { text: clean, olderOmitted: false };
  const cut = clean.slice(clean.length - MAX_LOG_CHARS);
  const lineStart = cut.indexOf('\n');
  return { text: lineStart >= 0 ? cut.slice(lineStart + 1) : cut, olderOmitted: true };
}

// --- History ---

/** PocketBase dates look like `2026-12-17 21:05:21.493Z`. */
export function recordTime(value: string | number): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Date.parse(value.replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** A filter value in PocketBase's date format. */
export function pocketBaseDate(time: number): string {
  return new Date(time).toISOString().replace('T', ' ');
}

/** One container's values out of a system's container_stats records, matched by name. */
export function toHistory(
  records: readonly ContainerStatsRecord[],
  name: string,
  loadedAt: number,
): ContainerHistory {
  const history: ContainerHistory = {
    times: [],
    cpuPercent: [],
    memoryBytes: [],
    sentBytesPerSecond: [],
    receivedBytesPerSecond: [],
    loadedAt,
  };
  for (const record of records) {
    const at = recordTime(record.created);
    if (at === null) continue;
    const stat = Array.isArray(record.stats) ? record.stats.find((s) => s?.n === name) : undefined;
    const memory = num(stat?.m);
    const bytes = Array.isArray(stat?.b) ? stat.b : null;
    const sent = num(bytes?.[0]) ?? (num(stat?.ns) === null ? null : num(stat?.ns)! * MEGABYTE);
    const received = num(bytes?.[1]) ?? (num(stat?.nr) === null ? null : num(stat?.nr)! * MEGABYTE);
    history.times.push(at);
    history.cpuPercent.push(num(stat?.c));
    history.memoryBytes.push(memory === null ? null : memory * MEGABYTE);
    history.sentBytesPerSecond.push(sent);
    history.receivedBytesPerSecond.push(received);
  }
  return history;
}
