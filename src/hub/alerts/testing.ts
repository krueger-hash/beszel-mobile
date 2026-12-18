/**
 * Test double of the alerts module for screen tests: the real hooks over a state you set, with
 * actions that record their calls and answer what you tell them. `mockHubModule()` in
 * `@/hub/testing` includes it.
 *
 * ```ts
 * alertsDouble.set({ alerts: [testAlert({ systemId: 'nas', kind: 'Disk', active: true })] });
 * alertsDouble.answers.saveAlerts = { ok: false, problem: 'unreachable' };
 * ```
 */
import { createAlertsHooks, createAlertsStore, emptyAlertsState, type AlertsState } from './hooks';
import * as kinds from './kinds';
import type { Alerts } from './live-alerts';
import * as quietHours from './quiet-hours';
import type { Alert, AlertActionResult, AlertHistoryEntry, QuietHours } from './types';

export interface AlertsDoubleState extends Omit<AlertsState, 'alerts'> {
  alerts: Alert[];
}

type Action =
  'loadOlderHistory' | 'saveAlerts' | 'removeAlerts' | 'saveQuietHours' | 'deleteQuietHours';

export interface AlertsDouble {
  alerts: Alerts;
  set(state: Partial<AlertsDoubleState>): void;
  answers: Record<Exclude<Action, 'loadOlderHistory'>, AlertActionResult>;
  calls: { action: Action; args: unknown[] }[];
  reset(): void;
}

let counter = 0;

export function testAlert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: `alert${++counter}`,
    systemId: 'system1',
    kind: 'CPU',
    threshold: 80,
    durationMinutes: 10,
    active: false,
    ...overrides,
  };
}

export function testHistoryEntry(overrides: Partial<AlertHistoryEntry> = {}): AlertHistoryEntry {
  return {
    id: `entry${++counter}`,
    alertId: null,
    systemId: 'system1',
    systemName: null,
    kind: 'CPU',
    subject: null,
    value: 80,
    startedAt: Date.UTC(2026, 11, 17, 8, 0),
    resolvedAt: Date.UTC(2026, 11, 17, 8, 6),
    ...overrides,
  };
}

export function testQuietHours(overrides: Partial<QuietHours> = {}): QuietHours {
  return {
    id: `quiet${++counter}`,
    systemId: null,
    repeat: 'daily',
    start: Date.UTC(2026, 11, 17, 22, 0),
    end: Date.UTC(2026, 11, 18, 6, 0),
    ...overrides,
  };
}

const defaultAnswers = (): AlertsDouble['answers'] => ({
  saveAlerts: { ok: true },
  removeAlerts: { ok: true },
  saveQuietHours: { ok: true },
  deleteQuietHours: { ok: true },
});

export function createAlertsDouble(): AlertsDouble {
  const store = createAlertsStore(emptyAlertsState('hub1'));
  const answer =
    (action: Exclude<Action, 'loadOlderHistory'>) =>
    async (...args: unknown[]) => {
      double.calls.push({ action, args });
      return double.answers[action];
    };
  const double: AlertsDouble = {
    alerts: {
      ...createAlertsHooks(store),
      loadOlderHistory: async () => {
        double.calls.push({ action: 'loadOlderHistory', args: [] });
      },
      dispose: () => {},
      saveAlerts: answer('saveAlerts'),
      removeAlerts: answer('removeAlerts'),
      saveQuietHours: answer('saveQuietHours'),
      deleteQuietHours: answer('deleteQuietHours'),
    },
    answers: defaultAnswers(),
    calls: [],
    set({ alerts, ...rest }) {
      store.setState(rest);
      if (alerts) store.setState({ alerts: Object.fromEntries(alerts.map((a) => [a.id, a])) });
    },
    reset() {
      store.setState(emptyAlertsState('hub1'), true);
      double.answers = defaultAnswers();
      double.calls.length = 0;
    },
  };
  return double;
}

export const alertsDouble = createAlertsDouble();

/** What `@/hub` exports for alerts, with the double in place of the live module. */
export function mockAlertsExports() {
  return {
    alerts: alertsDouble.alerts,
    ALERT_KINDS: kinds.ALERT_KINDS,
    alertKindSpec: kinds.alertKindSpec,
    checkDuration: kinds.checkDuration,
    checkThreshold: kinds.checkThreshold,
    scaleFor: kinds.scaleFor,
    addLocalDays: quietHours.addLocalDays,
    checkQuietHoursInput: quietHours.checkQuietHoursInput,
    newQuietHoursInput: quietHours.newQuietHoursInput,
    quietHoursSchedule: quietHours.quietHoursSchedule,
    toQuietHoursInput: quietHours.toQuietHoursInput,
  };
}
