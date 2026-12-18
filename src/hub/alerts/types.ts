/** Public types of alerts, alert history and quiet hours. Names follow GLOSSARY.md. */
import type { ActionProblem } from '../types';
import type { AlertKind } from './kinds';

export type { AlertKind, AlertKindSpec, AlertUnit, ThresholdScale, ThresholdSpec } from './kinds';

/** One alert: a rule of the signed-in user on one system. */
export interface Alert {
  id: string;
  systemId: string;
  /** The hub's alert name. Usually an AlertKind; a newer hub may send others. */
  kind: AlertKind | (string & {});
  /** In the kind's stored unit; 0 when the kind has none. */
  threshold: number;
  /** Minutes the condition must hold; 0 when the kind fires at once. */
  durationMinutes: number;
  /** The condition is met right now. */
  active: boolean;
}

/** An active alert, with when it became active when the hub's history says so. */
export interface ActiveAlert {
  /** The alert id, or for a hub-made entry (failing disk pool) the history entry id. */
  key: string;
  alert: Alert | null;
  systemId: string;
  kind: string;
  /** Which monitor or storage pool, when the entry names one. */
  subject: string | null;
  /** When it became active, in ms since the epoch; null when not known yet. */
  since: number | null;
}

/** One time an alert, or a hub check such as a storage pool's health, became active. */
export interface AlertHistoryEntry {
  id: string;
  /** Null for entries the hub made without an alert (storage pools). */
  alertId: string | null;
  systemId: string;
  /** The system's name as the hub expanded it; null when the system is gone. */
  systemName: string | null;
  /** The alert name, or `StoragePool` for pool health entries. */
  kind: string;
  /** Network monitor or storage pool name. */
  subject: string | null;
  /** Threshold, or for network monitors the measured value. Null when the entry has none. */
  value: number | null;
  startedAt: number;
  resolvedAt: number | null;
}

export type QuietHoursRepeat = 'daily' | 'once';

/** A window in which the hub sends no notifications. Times are stored in UTC. */
export interface QuietHours {
  id: string;
  /** Null for all systems. */
  systemId: string | null;
  repeat: QuietHoursRepeat;
  /**
   * In ms since the epoch. For daily windows only the UTC time of day counts: the hub compares
   * clock times in UTC and the window may cross midnight.
   */
  start: number;
  end: number;
}

export interface LocalTime {
  hour: number;
  minute: number;
}

export interface LocalDateTime extends LocalTime {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

/** Quiet hours as a person enters them, in the phone's local time. */
export type QuietHoursInput =
  | { repeat: 'daily'; systemId: string | null; start: LocalTime; end: LocalTime }
  | { repeat: 'once'; systemId: string | null; start: LocalDateTime; end: LocalDateTime };

/** Quiet hours as shown, in the phone's local time now. */
export interface QuietHoursSchedule {
  repeat: QuietHoursRepeat;
  start: LocalDateTime;
  end: LocalDateTime;
  /** Daily: the local end is on the next day. */
  crossesMidnight: boolean;
  activeNow: boolean;
  /** One-time windows that are over. */
  past: boolean;
}

export interface SaveAlertsInput {
  kind: AlertKind;
  /** In the stored unit; ignored for kinds without a threshold. */
  threshold: number;
  /** Ignored for kinds without a duration. */
  durationMinutes: number;
  systemIds: readonly string[];
  /** Replace existing alerts of this kind; without it, systems that have one keep theirs. */
  overwrite: boolean;
}

export type AlertActionProblem =
  | ActionProblem
  /** The values are outside the kind's limits, or the hub refused them as bad data. */
  | 'invalid';

export type AlertActionResult = { ok: true } | { ok: false; problem: AlertActionProblem };

export interface AlertHistoryState {
  /** Newest first; resolved and still active. */
  entries: readonly AlertHistoryEntry[];
  /** The newest entries have loaded at least once (or came from saved data). */
  loaded: boolean;
  /** Older entries exist on the hub. */
  hasMore: boolean;
  loadingOlder: boolean;
  /** Loading older entries failed; scrolling again retries. */
  olderFailed: boolean;
}
