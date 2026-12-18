/**
 * Pending package updates of one system at a time.
 *
 * The hub asks the agent, which answers from its own last check. The counts in the system's
 * record come from the same check, so the list loads again only when they change. The last
 * list is saved for offline use: package names and versions hold no secrets.
 */
import type { HubCore } from './hub';
import { isPackageUpdates, parsePackageUpdates } from './services-records';
import type { KeyValueStore } from './storage';
import { createSystemData, toDetailResult, type SystemDataState } from './system-data';
import type { PackageUpdates } from './updates-types';

export interface Updates {
  /** The system's pending package updates, kept loaded while `active` is true. */
  useUpdates(systemId: string, active?: boolean): SystemDataState<PackageUpdates>;
  reload(systemId: string): Promise<void>;
}

export interface UpdatesDeps {
  core: Pick<HubCore, 'request' | 'getState' | 'subscribe'>;
  storage: KeyValueStore;
  now(): number;
}

export const updatesKey = (hubId: string, systemId: string) =>
  `hub.${hubId}.updates.${systemId}.v1`;

export function createUpdates(deps: UpdatesDeps): Updates & { dispose(): void } {
  const data = createSystemData<PackageUpdates>({
    ...deps,
    name: 'updates',
    version: 1,
    async load(request, systemId) {
      const result = await request<unknown>({
        path: '/api/beszel/package-updates',
        query: { system: systemId },
      });
      return toDetailResult(result, parsePackageUpdates);
    },
    isValid: isPackageUpdates,
    changeKey: (system) => JSON.stringify(system.packageUpdates),
  });
  return { useUpdates: data.useData, reload: data.reload, dispose: data.dispose };
}
