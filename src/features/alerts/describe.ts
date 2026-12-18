/** Turns typed alerts, history entries and quiet hours into the words the screens show. */
import { formatClock, formatDate, formatDuration, formatNumber } from '@/components/format';
import {
  alertKindSpec,
  scaleFor,
  type ActiveAlert,
  type AlertHistoryEntry,
  type LocalDateTime,
  type QuietHoursSchedule,
  type System,
  type ThresholdSpec,
} from '@/hub';

import { strings, type KindName } from './strings';

export function kindName(kind: string): string {
  return strings.kindName[kind as KindName] ?? kind;
}

/** A threshold or value in its kind's unit, such as "90%", "81 °C", "2 GB/s" or "14 days". */
export function formatAlertValue(threshold: ThresholdSpec, value: number): string {
  switch (threshold.unit) {
    case 'percent':
      return `${formatNumber(value, 1)}%`;
    case 'celsius':
      return `${formatNumber(value, 1)} °C`;
    case 'days':
      return strings.days(value, formatNumber(value));
    case 'loadAverage':
      return formatNumber(value, 2);
    case 'megabytesPerSecond': {
      const scale = scaleFor(threshold, value);
      const gb = scale?.unit === 'gigabytesPerSecond';
      return `${formatNumber(gb ? value / 1024 : value, 1)} ${gb ? strings.unitGB : strings.unitMB}`;
    }
  }
}

/** The system's current value for a metric alert, in the alert's unit. */
function currentValue(kind: string, system: System | undefined): number | null {
  if (!system) return null;
  const u = system.usage;
  switch (kind) {
    case 'CPU':
      return u.cpuPercent;
    case 'Memory':
      return u.memoryPercent;
    case 'Disk':
      return u.diskPercent;
    case 'GPU':
      return u.gpuPercent;
    case 'Temperature':
      return system.temperatureCelsius;
    case 'Bandwidth':
      return u.bandwidthBytesPerSecond === null ? null : u.bandwidthBytesPerSecond / 1024 / 1024;
    case 'LoadAvg1':
      return u.loadAverage?.[0] ?? null;
    case 'LoadAvg5':
      return u.loadAverage?.[1] ?? null;
    case 'LoadAvg15':
      return u.loadAverage?.[2] ?? null;
    case 'Battery':
      return system.battery?.percent ?? null;
    default:
      return null;
  }
}

export interface AlertWords {
  title: string;
  detail: string;
  tone: 'down' | 'attention';
}

/** Title and detail of an active alert: "Disk at 91%", "Above 90% for 12 min". */
export function describeActive(
  active: ActiveAlert,
  system: System | undefined,
  now: number,
): AlertWords {
  const spec = alertKindSpec(active.kind);
  const duration = active.since === null ? null : formatDuration((now - active.since) / 1000);
  const tone = spec?.meansDown ? 'down' : 'attention';
  const plain = (title: string): AlertWords => ({
    title: active.subject ? strings.withSubject(title, active.subject) : title,
    detail: duration ? strings.activeFor(duration) : strings.active,
    tone,
  });

  if (active.kind === 'Status') {
    return {
      title: strings.connectionLost,
      detail: duration ? strings.downFor(duration) : strings.down,
      tone: 'down',
    };
  }
  if (active.kind === 'StoragePool') {
    return {
      title: strings.storagePoolProblem(active.subject ?? ''),
      detail: duration ? strings.activeFor(duration) : strings.active,
      tone,
    };
  }
  if (active.kind === 'ContainerHealth') return plain(strings.containerUnhealthy);
  if (active.kind === 'SystemdFailed') return plain(strings.serviceFailed);
  const threshold = spec?.threshold;
  if (!threshold || !active.alert) return plain(kindName(active.kind));

  const limit = formatAlertValue(threshold, active.alert.threshold);
  if (active.kind === 'NetworkMonitorCert') {
    return {
      ...plain(strings.certificateExpiring),
      detail: strings.expiresWithin(limit),
    };
  }
  const below = threshold.direction === 'below';
  const metric = strings.metric[active.kind] ?? kindName(active.kind);
  const value = currentValue(active.kind, system);
  // Show the current value only when it explains the alert: Disk watches every disk, the
  // system summary only one.
  const explains =
    value !== null && (below ? value < active.alert.threshold : value > active.alert.threshold);
  const title = explains
    ? strings.metricAt(metric, formatAlertValue(threshold, value))
    : below
      ? strings.metricBelow(metric, limit)
      : strings.metricAbove(metric, limit);
  const detail = duration
    ? below
      ? strings.belowFor(limit, duration)
      : strings.aboveFor(limit, duration)
    : below
      ? strings.below(limit)
      : strings.above(limit);
  return {
    title: active.subject ? strings.withSubject(title, active.subject) : title,
    detail,
    tone,
  };
}

/** Title of a history entry: "CPU above 80%", "Connection lost". */
export function describeEntry(entry: AlertHistoryEntry): string {
  const spec = alertKindSpec(entry.kind);
  const withSubject = (title: string) =>
    entry.subject ? strings.withSubject(title, entry.subject) : title;
  switch (entry.kind) {
    case 'Status':
      return strings.connectionLost;
    case 'StoragePool':
      return strings.storagePoolProblem(entry.subject ?? '');
    case 'ContainerHealth':
      return strings.containerUnhealthy;
    case 'SystemdFailed':
      return strings.serviceFailed;
    case 'NetworkMonitorCert':
      if (entry.value === null) return withSubject(strings.certificateExpiring);
      return withSubject(
        entry.value < 0
          ? strings.certificateExpired
          : `${strings.certificateExpiring}, ${strings.daysLeft(entry.value, formatNumber(entry.value))}`,
      );
    case 'NetworkMonitorLoss':
      // The hub records the measured loss here.
      if (entry.value === null || !spec?.threshold) return withSubject(kindName(entry.kind));
      return withSubject(
        strings.metricAt(
          strings.metric.NetworkMonitorLoss!,
          formatAlertValue(spec.threshold, entry.value),
        ),
      );
  }
  const threshold = spec?.threshold;
  if (!threshold || entry.value === null) return withSubject(kindName(entry.kind));
  const metric = strings.metric[entry.kind] ?? kindName(entry.kind);
  const limit = formatAlertValue(threshold, entry.value);
  return withSubject(
    threshold.direction === 'below'
      ? strings.metricBelow(metric, limit)
      : strings.metricAbove(metric, limit),
  );
}

const wallTime = (t: LocalDateTime) =>
  new Date(t.year, t.month - 1, t.day, t.hour, t.minute).getTime();

/** "Every day, 23:00 to 07:00" or "24 Dec 18:00 to 26 Dec 09:30". */
export function describeQuietHours(schedule: QuietHoursSchedule, now: number): string {
  const clock = (t: LocalDateTime) => formatClock(wallTime(t));
  if (schedule.repeat === 'daily') {
    const start = clock(schedule.start);
    const end = clock(schedule.end);
    return schedule.crossesMidnight
      ? strings.everyDayNextDay(start, end)
      : strings.everyDay(start, end);
  }
  const at = (t: LocalDateTime) => `${formatDate(wallTime(t), now)} ${clock(t)}`;
  return strings.once(at(schedule.start), at(schedule.end));
}

/** "Quiet now", "Over", or nothing. */
export function quietHoursState(schedule: QuietHoursSchedule): string | null {
  if (schedule.activeNow) return strings.quietNow;
  if (schedule.past) return strings.over;
  return null;
}

export { wallTime };
