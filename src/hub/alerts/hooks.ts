/** Alerts state and its React hooks, shared by the real module and its test double. */
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { createStore } from 'zustand/vanilla';

import { alertKindSpec } from './kinds';
import type { ActiveAlert, Alert, AlertHistoryEntry, AlertHistoryState, QuietHours } from './types';

export interface AlertsState {
  hubId: string | null;
  alerts: Readonly<Record<string, Alert>>;
  /** Newest first. */
  history: readonly AlertHistoryEntry[];
  historyLoaded: boolean;
  hasMoreHistory: boolean;
  loadingOlder: boolean;
  olderFailed: boolean;
  quietHours: readonly QuietHours[];
  quietHoursLoaded: boolean;
}

export const emptyAlertsState = (hubId: string | null = null): AlertsState => ({
  hubId,
  alerts: {},
  history: [],
  historyLoaded: false,
  hasMoreHistory: false,
  loadingOlder: false,
  olderFailed: false,
  quietHours: [],
  quietHoursLoaded: false,
});

export type AlertsStore = ReturnType<typeof createAlertsStore>;

export function createAlertsStore(initial: AlertsState = emptyAlertsState()) {
  return createStore<AlertsState>()(() => initial);
}

export interface AlertsHooks {
  /** Every alert of the signed-in user on the active hub. */
  useAlerts(): readonly Alert[];
  /** Active alerts: down first, then the rest, each newest first. */
  useActiveAlerts(): readonly ActiveAlert[];
  useHistory(): AlertHistoryState;
  useQuietHours(): { windows: readonly QuietHours[]; loaded: boolean };
  /** The same values once, outside React, such as for handling a notification. */
  snapshot(): AlertsSnapshot;
}

export interface AlertsSnapshot {
  alerts: readonly Alert[];
  activeAlerts: readonly ActiveAlert[];
  history: AlertHistoryState;
  quietHours: { windows: readonly QuietHours[]; loaded: boolean };
}

function isDown(kind: string): boolean {
  return alertKindSpec(kind)?.meansDown ?? false;
}

/** Joins triggered alerts with the open history entries that say since when. */
export function activeAlerts(
  alerts: Readonly<Record<string, Alert>>,
  history: readonly AlertHistoryEntry[],
): ActiveAlert[] {
  const open = new Map<string, AlertHistoryEntry[]>();
  const result: ActiveAlert[] = [];
  for (const entry of history) {
    if (entry.resolvedAt !== null) continue;
    if (entry.alertId === null) {
      result.push({
        key: entry.id,
        alert: null,
        systemId: entry.systemId,
        kind: entry.kind,
        subject: entry.subject,
        since: entry.startedAt,
      });
      continue;
    }
    const list = open.get(entry.alertId) ?? [];
    list.push(entry);
    open.set(entry.alertId, list);
  }
  for (const alert of Object.values(alerts)) {
    if (!alert.active) continue;
    const entries = open.get(alert.id) ?? [];
    const subjects = [...new Set(entries.map((e) => e.subject).filter((s) => s !== null))];
    result.push({
      key: alert.id,
      alert,
      systemId: alert.systemId,
      kind: alert.kind,
      subject: subjects.length === 1 ? subjects[0]! : null,
      since: entries.length > 0 ? Math.min(...entries.map((e) => e.startedAt)) : null,
    });
  }
  return result.sort(
    (a, b) =>
      Number(isDown(b.kind)) - Number(isDown(a.kind)) ||
      (b.since ?? Infinity) - (a.since ?? Infinity) ||
      a.key.localeCompare(b.key),
  );
}

export function createAlertsHooks(store: AlertsStore): AlertsHooks {
  return {
    snapshot() {
      const s = store.getState();
      return {
        alerts: Object.values(s.alerts),
        activeAlerts: activeAlerts(s.alerts, s.history),
        history: {
          entries: s.history,
          loaded: s.historyLoaded,
          hasMore: s.hasMoreHistory,
          loadingOlder: s.loadingOlder,
          olderFailed: s.olderFailed,
        },
        quietHours: { windows: s.quietHours, loaded: s.quietHoursLoaded },
      };
    },
    useAlerts() {
      const alerts = useStore(store, (s) => s.alerts);
      return useMemo(() => Object.values(alerts), [alerts]);
    },
    useActiveAlerts() {
      const alerts = useStore(store, (s) => s.alerts);
      const history = useStore(store, (s) => s.history);
      return useMemo(() => activeAlerts(alerts, history), [alerts, history]);
    },
    useHistory: () =>
      useStore(
        store,
        useShallow((s): AlertHistoryState => ({
          entries: s.history,
          loaded: s.historyLoaded,
          hasMore: s.hasMoreHistory,
          loadingOlder: s.loadingOlder,
          olderFailed: s.olderFailed,
        })),
      ),
    useQuietHours: () =>
      useStore(
        store,
        useShallow((s) => ({ windows: s.quietHours, loaded: s.quietHoursLoaded })),
      ),
  };
}
