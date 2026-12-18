/**
 * The signed-in user's alerts, alert history and quiet hours on the active hub.
 *
 * ```tsx
 * const active = alerts.useActiveAlerts();
 * const result = await alerts.saveAlerts({ kind: 'CPU', threshold: 90, durationMinutes: 10,
 *   systemIds: ['a', 'b'], overwrite: true });
 * ```
 */
import { hubCore } from '../instance';
import { createAlerts, type Alerts } from './live-alerts';

export const alerts: Alerts = createAlerts(hubCore);

export type { Alerts } from './live-alerts';
export {
  ALERT_KINDS,
  alertKindSpec,
  checkDuration,
  checkThreshold,
  scaleFor,
  type ThresholdProblem,
} from './kinds';
export {
  addLocalDays,
  checkQuietHoursInput,
  newQuietHoursInput,
  quietHoursSchedule,
  toQuietHoursInput,
  type QuietHoursInputProblem,
} from './quiet-hours';
