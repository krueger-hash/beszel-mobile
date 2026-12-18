/** Public types of the network monitors part of the hub module. Names follow GLOSSARY.md. */
import type { ActionProblem } from './types';

/**
 * How a network monitor reaches its target. `https` is an HTTP monitor whose target starts with
 * `https://`; the hub stores both as `http`.
 */
export type MonitorKind = 'icmp' | 'tcp' | 'http' | 'https' | 'dns';

/**
 * What the monitor's latest result says, without looking at its system.
 *
 * - `up`: the last check got an answer
 * - `down`: the last check got no answer
 * - `paused`: a person turned the monitor off
 * - `pending`: the monitor has not reported a result yet
 */
export type MonitorStatus = 'up' | 'down' | 'paused' | 'pending';

export interface MonitorCertificate {
  /** When the leaf certificate expires, in ms since the epoch. */
  expiresAt: number;
  issuer: string | null;
}

export interface NetworkMonitor {
  id: string;
  systemId: string;
  /** Only hubs newer than 0.21.2 have monitor names; null there and when unnamed. */
  name: string | null;
  /** The address as configured, such as `https://shop.example.com` or `1.1.1.1`. */
  target: string;
  kind: MonitorKind;
  /** The TCP port; null for other kinds. */
  port: number | null;
  /** The DNS server asked; null for other kinds and the system's default resolver. */
  dnsServer: string | null;
  /** HTTPS monitors that accept any certificate. */
  skipsTlsCheck: boolean;
  status: MonitorStatus;
  /** Seconds between checks. */
  intervalSeconds: number | null;
  /** Response times in ms. Null when there is no answer to measure. */
  responseMs: number | null;
  averageResponse1hMs: number | null;
  minResponse1hMs: number | null;
  maxResponse1hMs: number | null;
  /** Packet loss over the last hour, 0 to 100. */
  loss1hPercent: number | null;
  /** The latest certificate seen, for HTTPS monitors. */
  certificate: MonitorCertificate | null;
  /** When the hub last stored a result, in ms since the epoch. */
  updatedAt: number | null;
}

export interface MonitorsStatus {
  /** Monitors came from the hub in this session, not only from saved data. */
  loaded: boolean;
  /** When the monitors were last confirmed by the hub, in ms since the epoch. */
  dataTime: number | null;
  /** Why the last load failed, if it did. */
  problem: ActionProblem | null;
}

/** Enough to ask the hub about one monitor. */
export interface MonitorRef {
  id: string;
  systemId: string;
}

/**
 * Ranges with stored monitor history. The web dashboard offers no 1 minute range for monitors,
 * so neither does the app.
 */
export type MonitorHistoryRange = '1h' | '12h' | '24h' | '1w' | '30d';

export type MonitorResult<T> = { ok: true; data: T } | { ok: false; problem: ActionProblem };

export interface MonitorHistory {
  /** Record times in ms since the epoch, ascending. */
  times: number[];
  /** Average, lowest and highest response time per record, in ms; null when nothing answered. */
  averageMs: (number | null)[];
  minMs: (number | null)[];
  maxMs: (number | null)[];
  /** Share of checks without an answer per record, 0 to 100; null when nothing was checked. */
  lossPercent: (number | null)[];
  /** When the history was loaded, in ms since the epoch: the end of its time axis. */
  loadedAt: number;
}
