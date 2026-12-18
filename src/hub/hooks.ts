/** React hooks over the hub store, shared by the real hub and its test double. */
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import type { HubStore, HubState } from './store';
import type { HubStatus, SavedHub, System, SystemCounts, SystemStatus } from './types';

export interface HubHooks {
  useSavedHubs(): readonly SavedHub[];
  useActiveHub(): SavedHub | null;
  useHubStatus(): HubStatus;
  /**
   * Data age in ms: 0 while live, otherwise time since the hub last confirmed the data
   * (the last successful load, or the moment the live connection dropped). Null with no
   * data. Re-renders every `tickMs`.
   */
  useDataAge(tickMs?: number): number | null;
  /** System ids: down first, then needing attention, then the rest, each by name. */
  useSystemIds(): readonly string[];
  /** Name of every system by id, for search. Re-renders only when a name changes. */
  useSystemNames(): Readonly<Record<string, string>>;
  /** Status of every system by id. Re-renders only when a status changes. */
  useSystemStatuses(): Readonly<Record<string, SystemStatus>>;
  useSystem(systemId: string): System | undefined;
  /** Selects part of one system; re-renders only when that part changes (shallowly). */
  useSystem<T>(systemId: string, select: (system: System | undefined) => T): T;
  useSystemCounts(): SystemCounts;
  /** Whether the signed-in user may pause and resume systems. */
  useCanPauseSystems(): boolean;
}

export function createHubHooks(store: HubStore, now: () => number): HubHooks {
  const useHubState = <T>(select: (s: HubState) => T): T => useStore(store, useShallow(select));
  const useHubStatus = () =>
    useHubState((s): HubStatus => ({ connection: s.connection, dataTime: s.dataTime }));

  return {
    useSavedHubs: () => useStore(store, (s) => s.hubs),
    useActiveHub: () => useStore(store, (s) => s.hubs.find((h) => h.id === s.activeHubId) ?? null),
    useHubStatus,
    useDataAge(tickMs = 15_000) {
      const { connection, dataTime } = useHubStatus();
      const [, setTick] = useState(0);
      const ticking = connection !== 'live' && dataTime !== null;
      useEffect(() => {
        if (!ticking) return;
        const timer = setInterval(() => setTick((t) => t + 1), tickMs);
        return () => clearInterval(timer);
      }, [ticking, tickMs]);
      if (connection === 'live') return 0;
      if (dataTime === null) return null;
      return Math.max(0, now() - dataTime);
    },
    useSystemIds: () => useStore(store, (s) => s.systemIds),
    useSystemNames: () =>
      useHubState((s) => {
        const names: Record<string, string> = {};
        for (const id of s.systemIds) names[id] = s.systems[id]?.name ?? '';
        return names;
      }),
    useSystemStatuses: () =>
      useHubState((s) => {
        const statuses: Record<string, SystemStatus> = {};
        for (const id of s.systemIds) {
          const system = s.systems[id];
          if (system) statuses[id] = system.status;
        }
        return statuses;
      }),
    useSystem: (<T>(systemId: string, select?: (system: System | undefined) => T) =>
      useHubState((s) =>
        select ? select(s.systems[systemId]) : s.systems[systemId],
      )) as HubHooks['useSystem'],
    useSystemCounts: () =>
      useHubState((s) => {
        const counts: SystemCounts = {
          total: 0,
          up: 0,
          down: 0,
          paused: 0,
          pending: 0,
          needsAttention: 0,
        };
        for (const system of Object.values(s.systems)) {
          counts.total++;
          counts[system.status]++;
          if (system.needsAttention) counts.needsAttention++;
        }
        return counts;
      }),
    useCanPauseSystems: () =>
      useStore(store, (s) => {
        const hub = s.hubs.find((h) => h.id === s.activeHubId);
        return !!hub && !hub.signInRequired && hub.role !== null && hub.role !== 'readonly';
      }),
  };
}
