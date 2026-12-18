/**
 * How a network monitor is shown: its label, whether it is a problem, and the order of a list.
 * Thresholds follow the web dashboard (`network-monitors-columns.tsx` and
 * `network-monitor-utils.ts` at 0.21.2).
 */
import { formatNumber } from '@/components/format';
import type { NetworkMonitor, SystemStatus } from '@/hub';

import { text } from './text';

/** Packet loss over the last hour above this share is a problem, as the dashboard's red dot. */
export const HIGH_LOSS_PERCENT = 20;
/** Certificate levels, as the dashboard's dots: red under 7 days or expired, yellow under 14. */
export const CERTIFICATE_CRITICAL_DAYS = 7;
export const CERTIFICATE_WARNING_DAYS = 14;

const DAY = 86_400_000;

/**
 * - `down`: the target did not answer the last check
 * - `critical`: it answers, but its certificate expired or expires within 7 days
 * - `attention`: it answers, but loses many packets or its certificate expires within 14 days
 * - `normal`: nothing wrong, or nothing known yet
 * - `muted`: not checked now, because the monitor is paused or its system is not up or unknown
 */
export type MonitorTone = 'down' | 'critical' | 'attention' | 'normal' | 'muted';

export type CertificateLevel = 'ok' | 'warning' | 'critical';

/** What the dashboard shows as the target: no `http(s)://`, and `host:port` for TCP. */
export function targetLabel(monitor: Pick<NetworkMonitor, 'target' | 'kind' | 'port'>): string {
  if (monitor.kind === 'http' || monitor.kind === 'https') {
    return monitor.target.replace(/^https?:\/\//i, '');
  }
  if (monitor.kind === 'tcp' && monitor.port !== null) {
    const host =
      monitor.target.includes(':') && !monitor.target.startsWith('[')
        ? `[${monitor.target}]`
        : monitor.target;
    return `${host}:${monitor.port}`;
  }
  return monitor.target;
}

/** The monitor's name where the hub has one, else its target. */
export function monitorLabel(monitor: NetworkMonitor): string {
  return monitor.name ?? targetLabel(monitor);
}

/** Whole days until the certificate expires; negative once expired. */
export function certificateDaysLeft(expiresAt: number, now: number): number {
  return Math.floor((expiresAt - now) / DAY);
}

/** How close the certificate is to expiry, as the dashboard colours it. */
export function certificateLevel(monitor: NetworkMonitor, now: number): CertificateLevel {
  if (!monitor.certificate) return 'ok';
  const days = certificateDaysLeft(monitor.certificate.expiresAt, now);
  if (days < CERTIFICATE_CRITICAL_DAYS) return 'critical';
  if (days < CERTIFICATE_WARNING_DAYS) return 'warning';
  return 'ok';
}

export function highLoss(monitor: NetworkMonitor): boolean {
  return (monitor.loss1hPercent ?? 0) > HIGH_LOSS_PERCENT;
}

/** Whether the monitor is not checked now. A system the hub does not list counts as not up. */
function muted(monitor: NetworkMonitor, systemStatus: SystemStatus | undefined): boolean {
  return monitor.status === 'paused' || systemStatus !== 'up';
}

export function toneOf(
  monitor: NetworkMonitor,
  systemStatus: SystemStatus | undefined,
  now: number,
): MonitorTone {
  if (muted(monitor, systemStatus)) return 'muted';
  if (monitor.status === 'down') return 'down';
  const certificate = certificateLevel(monitor, now);
  if (certificate === 'critical') return 'critical';
  if (highLoss(monitor) || certificate === 'warning') return 'attention';
  return 'normal';
}

const RANK: Record<MonitorTone, number> = {
  down: 0,
  critical: 1,
  attention: 2,
  normal: 3,
  muted: 4,
};

/**
 * Problems first: down, then a certificate expired or within 7 days, then high loss or a
 * certificate within 14 days, then the rest.
 */
export function sortMonitors(
  monitors: readonly NetworkMonitor[],
  systemStatus: (systemId: string) => SystemStatus | undefined,
  now: number,
  systemName: (systemId: string) => string = () => '',
): NetworkMonitor[] {
  const keyed = monitors.map((m) => ({
    m,
    rank: RANK[toneOf(m, systemStatus(m.systemId), now)],
    system: systemName(m.systemId),
    label: monitorLabel(m),
  }));
  keyed.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.system.localeCompare(b.system) ||
      a.label.localeCompare(b.label, undefined, { numeric: true }) ||
      a.m.id.localeCompare(b.m.id),
  );
  return keyed.map((k) => k.m);
}

/** A response time as the dashboard prints it: "850 μs", "4.41 ms", "212 ms", "1.20 s". */
export function formatResponse(ms: number): string {
  if (!Number.isFinite(ms)) return '–';
  if (ms < 1) return `${formatNumber(Math.round(ms * 1000))} μs`;
  if (ms < 9.995) return `${formatNumber(ms, 2)} ms`;
  if (ms < 99.95) return `${formatNumber(ms, 1)} ms`;
  if (ms < 999.5) return `${formatNumber(ms)} ms`;
  const s = ms / 1000;
  return `${formatNumber(s, s < 9.995 ? 2 : 1)} s`;
}

export function formatLoss(percent: number): string {
  if (!Number.isFinite(percent)) return '–';
  if (percent === 0 || percent === 100) return `${formatNumber(percent)}%`;
  return `${formatNumber(percent, percent >= 10 ? 1 : 2)}%`;
}

/** Status words, never colour alone: "Up · 4.41 ms", "Down", "Not checked: system down". */
export function statusWords(monitor: NetworkMonitor, systemStatus: SystemStatus | undefined) {
  if (monitor.status === 'paused') return text.status.paused;
  if (systemStatus === undefined) return text.status.systemUnknown;
  if (systemStatus !== 'up') return text.status.systemNotUp[systemStatus];
  if (monitor.status === 'down') return text.status.down;
  if (monitor.status === 'pending') return text.status.pending;
  return monitor.responseMs === null
    ? text.status.up
    : text.status.upWith(formatResponse(monitor.responseMs));
}

/** "Expires in 23 days", "Expires today", "Expired 3 days ago". */
export function certificateWords(expiresAt: number, now: number): string {
  if (expiresAt <= now) return text.certificate.expired(Math.floor((now - expiresAt) / DAY));
  return text.certificate.expiresIn(certificateDaysLeft(expiresAt, now));
}
