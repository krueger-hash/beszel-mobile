/**
 * The words under a system's name.
 *
 * Only what the hub tells us. Released hubs (0.21.2) send neither container counts nor
 * when a system was last seen, so a down system then says just "Down", and an up one
 * says how long it has been up. Which metric an alert watches is not part of a system
 * either, so a system that needs attention counts its active alerts.
 */
import { formatDuration } from '@/components/format';
import type { System } from '@/hub';

import { text } from './text';

const HOUR = 3600;
const DAY = 86400;

/** Uptime rounded down to days, hours or minutes, so the text changes rarely. */
function coarseDuration(seconds: number): string {
  if (seconds >= DAY) return formatDuration(Math.floor(seconds / DAY) * DAY);
  if (seconds >= HOUR) return formatDuration(Math.floor(seconds / HOUR) * HOUR);
  return formatDuration(seconds);
}

/** "Down for 12 min", from when the hub last heard from the system. */
export function downForText(lastSeenAt: number, now: number): string {
  return text.status.downFor(Math.max(0, (now - lastSeenAt) / 1000));
}

/** `now` matters only for a down system whose last contact the hub reports. */
export function statusText(system: System, now = Date.now()): string {
  switch (system.status) {
    case 'down':
      return system.lastSeenAt === null ? text.status.down : downForText(system.lastSeenAt, now);
    case 'paused':
      return text.status.paused;
    case 'pending':
      return text.status.pending;
    case 'up':
      break;
  }
  if (system.needsAttention) return text.status.alerts(system.activeAlertCount);
  const containers = system.containers;
  if (containers && containers.running > 0) {
    return containers.withIssues > 0
      ? text.status.containersWithIssues(containers.running, containers.withIssues)
      : text.status.containers(containers.running);
  }
  if (system.uptimeSeconds !== null) {
    return text.status.upFor(coarseDuration(system.uptimeSeconds));
  }
  return text.status.up;
}
