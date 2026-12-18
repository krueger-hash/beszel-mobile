import { createStore } from 'zustand/vanilla';

import type { AlertRecord } from './records';
import type { ConnectionState, SavedHub, System } from './types';

export interface HubState {
  hubs: readonly SavedHub[];
  activeHubId: string | null;
  connection: ConnectionState;
  /** When the shown data was last known to be current, in ms since the epoch. */
  dataTime: number | null;
  systems: Readonly<Record<string, System>>;
  /** Down first, then needing attention, then the rest; each by name. */
  systemIds: readonly string[];
  /** The signed-in user's alerts as the hub sends them; src/hub/alerts maps them. */
  alerts: readonly AlertRecord[];
}

export type HubStore = ReturnType<typeof createHubStore>;

export function createHubStore(initial: HubState) {
  return createStore<HubState>()(() => initial);
}
