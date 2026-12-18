/**
 * The systemd services of one system at a time, with their details and journal logs.
 *
 * The list comes from the `systemd_services` collection, which the hub fills from each agent
 * report (about every 10 minutes); it is saved for offline use. Details and logs come from the
 * agent on request and are never saved: they can hold secrets.
 */
import { cleanLogs } from './containers-records';
import type { HubCore } from './hub';
import { SERVICE_FIELDS, isService, latestServices, parseServiceDetails } from './services-records';
import type { Service, ServiceDetails, ServiceLogs, ServiceRef } from './services-types';
import { listAll } from './session';
import type { KeyValueStore } from './storage';
import {
  createSystemData,
  toDetailResult,
  type DetailResult,
  type SystemDataState,
} from './system-data';

export interface Services {
  /** The system's services, kept loaded while `active` is true. */
  useServices(systemId: string, active?: boolean): SystemDataState<readonly Service[]>;
  reload(systemId: string): Promise<void>;
  /** What systemd reports about a service. Keep it in memory only. */
  fetchDetails(service: ServiceRef): Promise<DetailResult<ServiceDetails>>;
  /** The service's latest journal lines. Keep them in memory only. */
  fetchLogs(service: ServiceRef): Promise<DetailResult<ServiceLogs>>;
}

export interface ServicesDeps {
  core: Pick<HubCore, 'request' | 'getState' | 'subscribe'>;
  storage: KeyValueStore;
  now(): number;
}

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
/** Agents report services every 10 minutes; reload a little before the next report is due. */
const MAX_AGE_MS = 9.5 * 60_000;

export const servicesKey = (hubId: string, systemId: string) =>
  `hub.${hubId}.services.${systemId}.v1`;

export function createServices(deps: ServicesDeps): Services & { dispose(): void } {
  const { core } = deps;
  const data = createSystemData<readonly Service[]>({
    ...deps,
    name: 'services',
    version: 1,
    async load(request, systemId) {
      if (!SAFE_ID.test(systemId)) return { ok: false, problem: 'unexpected' };
      const result = await listAll<unknown>({ request }, 'systemd_services', {
        fields: SERVICE_FIELDS,
        filter: `system='${systemId}'`,
        sort: 'name',
      });
      return toDetailResult(result, (items) =>
        Array.isArray(items) ? latestServices(items, systemId) : null,
      );
    },
    isValid: (saved): saved is readonly Service[] => Array.isArray(saved) && saved.every(isService),
    changeKey: (system) => JSON.stringify(system.services),
    maxAgeMs: MAX_AGE_MS,
  });

  return {
    useServices: data.useData,
    reload: data.reload,

    async fetchDetails(ref) {
      const result = await core.request<unknown>({
        path: '/api/beszel/systemd/info',
        query: { system: ref.systemId, service: ref.name },
      });
      return toDetailResult(result, (body) =>
        typeof body === 'object' && body !== null && 'details' in body
          ? parseServiceDetails(body.details)
          : null,
      );
    },

    async fetchLogs(ref) {
      const result = await core.request<unknown>({
        path: '/api/beszel/systemd/logs',
        query: { system: ref.systemId, service: ref.name },
      });
      const logs = toDetailResult(result, (body) =>
        typeof body === 'object' && body !== null && 'logs' in body && typeof body.logs === 'string'
          ? body.logs
          : null,
      );
      if (!logs.ok) return logs;
      if (logs.data !== '') return { ok: true, data: { available: true, ...cleanLogs(logs.data) } };
      // The hub answers with no logs both when there are none and when the agent cannot read
      // the journal; the system's `jl` flag tells which.
      const system = await core.request<{ info?: { jl?: unknown } }>({
        path: `/api/collections/systems/records/${encodeURIComponent(ref.systemId)}`,
        query: { fields: 'info' },
      });
      if (system.ok && system.data?.info?.jl !== true) {
        return { ok: true, data: { available: false } };
      }
      return { ok: true, data: { available: true, text: '', olderOmitted: false } };
    },

    dispose: data.dispose,
  };
}
