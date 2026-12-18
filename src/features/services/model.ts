import type { Service, ServiceState } from '@/hub';

import { text } from './text';

/** Trouble first: failed, then services changing state, then active, then inactive. */
const rank: Record<ServiceState, number> = {
  failed: 0,
  activating: 1,
  deactivating: 1,
  reloading: 1,
  active: 2,
  inactive: 3,
};

export type ServiceTone = 'normal' | 'down' | 'attention';

export function toneOf(service: Pick<Service, 'state'>): ServiceTone {
  if (service.state === 'failed') return 'down';
  return rank[service.state] === 1 ? 'attention' : 'normal';
}

/** Words for a service's state, such as "Active, running" or "Failed". */
export function stateWords(service: Pick<Service, 'state' | 'subState'>): string {
  const state = text.state[service.state];
  const sub = text.subState[service.subState];
  // "Failed, failed" says nothing twice.
  return service.subState === 'unknown' || sub.toLowerCase() === state.toLowerCase()
    ? state
    : `${state}, ${sub}`;
}

/** Every search word must appear in the name or state words. */
export function matchesQuery(service: Service, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = `${service.name} ${stateWords(service)}`.toLowerCase();
  return words.every((w) => haystack.includes(w));
}

export function orderServices(services: readonly Service[]): Service[] {
  return [...services].sort(
    (a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name),
  );
}

/** Failed services first, then by name, filtered by the search. */
export function buildServiceList(services: readonly Service[], query: string): Service[] {
  return orderServices(services.filter((s) => matchesQuery(s, query)));
}
