/** Public types of the hub module. Names follow GLOSSARY.md. */

export type SystemStatus = 'up' | 'down' | 'paused' | 'pending';

export type OperatingSystem = 'linux' | 'darwin' | 'windows' | 'freebsd';

export type BatteryState = 'unknown' | 'empty' | 'full' | 'charging' | 'discharging' | 'idle';

export interface SystemUsage {
  cpuPercent: number | null;
  memoryPercent: number | null;
  diskPercent: number | null;
  /** Highest GPU utilisation, null when the system has no GPU data. */
  gpuPercent: number | null;
  /** Network traffic, sent plus received. */
  bandwidthBytesPerSecond: number | null;
  /** 1, 5 and 15 minute load averages. */
  loadAverage: readonly [number, number, number] | null;
}

export interface System {
  id: string;
  name: string;
  host: string;
  port: string;
  status: SystemStatus;
  /** Up with at least one active alert. Down systems never need attention. */
  needsAttention: boolean;
  /** Active alerts of the signed-in user on this system, counted whatever the status. */
  activeAlertCount: number;
  usage: SystemUsage;
  /** Temperature the hub picked for dashboards. */
  temperatureCelsius: number | null;
  /**
   * Running containers and those with problems. Released hubs (0.21.2) do not send this
   * summary, so it is null there; the containers feature counts them instead.
   */
  containers: { running: number; withIssues: number } | null;
  services: { total: number; failed: number } | null;
  packageUpdates: { total: number; security: number | null } | null;
  battery: { percent: number; state: BatteryState } | null;
  uptimeSeconds: number | null;
  /**
   * When the agent last delivered data, in ms since the epoch. Released hubs (0.21.2)
   * do not send it, so it is null there.
   */
  lastSeenAt: number | null;
  agentVersion: string | null;
  hostname: string | null;
  kernel: string | null;
  os: OperatingSystem | null;
  /** Operating system name, such as `Debian GNU/Linux 12 (bookworm)`. */
  osName: string | null;
  cpuModel: string | null;
  cpuCores: number | null;
  cpuThreads: number | null;
}

export type UserRole = 'admin' | 'user' | 'readonly';

export interface SavedHub {
  id: string;
  /** Normalised address, such as `https://beszel.example.com`. */
  url: string;
  /** Short name for lists: the host and any base path. */
  label: string;
  /** Plain http: the UI warns about it. */
  insecure: boolean;
  email: string;
  /** The signed-in user's record id on the hub. */
  userId: string;
  role: UserRole | null;
  /** Hub version as last seen, such as `0.21.2`. */
  version: string | null;
  /** The hub rejected the saved sign-in. Cached data stays visible. */
  signInRequired: boolean;
}

/**
 * - `none`: no active hub
 * - `connecting`: loading fresh data
 * - `live`: receiving live updates
 * - `reconnecting`: the live connection dropped and is being restored
 * - `polling`: the hub answers but live updates are not available, for example behind a
 *   proxy that buffers them; data is reloaded every so often and `dataTime` tells its age
 * - `unreachable`: the hub does not answer; retrying in the background. A hub reached
 *   before in this session gets this only after several failed attempts.
 * - `signInRequired`: the hub rejected the saved sign-in
 * - `background`: the app is in the background and the connection is closed
 */
export type ConnectionState =
  | 'none'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'polling'
  | 'unreachable'
  | 'signInRequired'
  | 'background';

export interface HubStatus {
  connection: ConnectionState;
  /**
   * When the shown data was last known to be current, in ms since the epoch.
   * While `connection` is `live` the data is current.
   */
  dataTime: number | null;
}

export interface SystemCounts {
  total: number;
  up: number;
  down: number;
  paused: number;
  pending: number;
  needsAttention: number;
}

// --- Address check and sign-in ---

export type AddressProblem = 'invalid' | 'unreachable' | 'notBeszel' | 'tooOld';

export type AddressCheck =
  | {
      ok: true;
      url: string;
      insecure: boolean;
      /** Null when the hub does not reveal its version before sign-in. */
      version: string | null;
    }
  | { ok: false; problem: AddressProblem; url?: string; version?: string };

export type SignInProblem =
  | 'invalidAddress'
  /** The address is plain http and the caller did not allow it; `url` says which. */
  | 'insecure'
  | 'wrongPassword'
  | 'wrongCode'
  | 'rateLimited'
  | 'unreachable'
  | 'notBeszel'
  | 'tooOld'
  /** The saved hub was removed while signing in to it again. */
  | 'cancelled'
  | 'unexpected';

/** Opaque state between the password step and the emailed one-time code. */
export interface CodeChallenge {
  readonly url: string;
  readonly email: string;
  readonly mfaId: string;
  readonly otpId: string;
  /** The saved hub this sign-in renews, from `SignInInput.replaces`. */
  readonly replaces?: string;
}

export type SignInResult =
  | { status: 'signedIn'; hub: SavedHub }
  | { status: 'codeRequired'; challenge: CodeChallenge }
  | { status: 'failed'; problem: SignInProblem; version?: string; url?: string };

export type ResendCodeResult =
  | { ok: true; challenge: CodeChallenge }
  | { ok: false; problem: 'rateLimited' | 'unreachable' | 'unexpected' };

// --- Actions on the active hub ---

export type ActionProblem =
  | 'forbidden'
  | 'notFound'
  | 'unreachable'
  | 'signInRequired'
  | 'noActiveHub'
  | 'cancelled'
  | 'unexpected';

export type ActionResult = { ok: true } | { ok: false; problem: ActionProblem };
