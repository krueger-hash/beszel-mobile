/**
 * Hub access: the only part of the app that talks to a hub.
 *
 * ```tsx
 * // once, in the root layout
 * useEffect(() => hub.start(), []);
 *
 * // a systems screen
 * const ids = hub.useSystemIds();
 * const memory = hub.useSystem(id, (s) => s?.usage.memoryPercent ?? null);
 * ```
 */
import type { Hub } from './hub';
import { hubCore } from './instance';

export const hub: Hub = hubCore;
export { history } from './history-instance';

export type { Hub, SignInInput } from './hub';
export { MINIMUM_HUB_VERSION } from './address';
export type * from './types';
export type { History, HistoryStatus, SystemHistory, WatchOptions } from './history';
export type {
  ContainerPoint,
  ContainerUsage,
  CpuStates,
  ExtraDiskPoint,
  GpuPoint,
  HistoryRange,
  StatsPoint,
} from './history-records';
export { containers } from './containers-instance';
export type { Containers } from './containers';
export type * from './containers-types';
export * from './alerts';
export type * from './alerts/types';
export { storageHealth } from './storage-health-instance';
export type { StorageHealth, StorageWatchOptions } from './storage-health';
export type * from './storage-health-types';
export { monitors } from './monitors-instance';
export type { Monitors } from './monitors';
export type * from './monitors-types';
export { services, updates } from './services-instance';
export type { Services } from './services';
export type { Updates } from './updates';
export type { DetailProblem, DetailResult, SystemDataState } from './system-data';
export type * from './services-types';
export type * from './updates-types';
