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

export type { Hub, SignInInput } from './hub';
export { MINIMUM_HUB_VERSION } from './address';
export type * from './types';
