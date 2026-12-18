/** Searching, sorting and grouping containers for the list. Pure, so it is easy to test. */
import type { Container } from '@/hub';

import { text } from './text';

export type SortKey = 'name' | 'cpu' | 'memory' | 'network';
export type GroupKey = 'none' | 'system' | 'stack';

/** System names by id. */
export type SystemNames = Readonly<Record<string, string>>;

export type ListItem =
  | { kind: 'group'; key: string; title: string; count: number; unhealthy: number }
  | { kind: 'container'; key: string; id: string };

export interface ListOptions {
  query: string;
  sort: SortKey;
  group: GroupKey;
}

export interface BuiltList {
  items: ListItem[];
  /** Containers that match the search. */
  matched: number;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

export const systemName = (systems: SystemNames, id: string) => systems[id] ?? text.unknownSystem;

/** Every word of the query appears in the name, image, system name or stack. */
export function matchesQuery(container: Container, system: string, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack =
    `${container.name} ${container.image} ${system} ${container.stack ?? ''}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

const metricOf: Record<Exclude<SortKey, 'name'>, (c: Container) => number | null> = {
  cpu: (c) => c.cpuPercent,
  memory: (c) => c.memoryBytes,
  network: (c) => c.networkBytesPerSecond,
};

/** Unhealthy first; then by name, or by the metric from high to low with unknown values last. */
export function compareContainers(sort: SortKey) {
  return (a: Container, b: Container): number => {
    const trouble = Number(b.health === 'unhealthy') - Number(a.health === 'unhealthy');
    if (trouble !== 0) return trouble;
    if (sort !== 'name') {
      const va = metricOf[sort](a);
      const vb = metricOf[sort](b);
      if (va !== vb) {
        if (va === null) return 1;
        if (vb === null) return -1;
        return vb - va;
      }
    }
    return byName(a.name, b.name) || a.id.localeCompare(b.id);
  };
}

/** Whether the hub reports stacks: released hubs (0.21.2) never do. */
export function hasStacks(containers: Iterable<Container>): boolean {
  for (const c of containers) if (c.stack) return true;
  return false;
}

export function buildList(
  containers: Iterable<Container>,
  systems: SystemNames,
  { query, sort, group }: ListOptions,
): BuiltList {
  const matched = [...containers].filter((c) =>
    matchesQuery(c, systemName(systems, c.systemId), query),
  );
  matched.sort(compareContainers(sort));
  const row = (c: Container): ListItem => ({ kind: 'container', key: c.id, id: c.id });
  if (group === 'none') return { items: matched.map(row), matched: matched.length };

  const groups = new Map<string, { title: string; members: Container[]; last: boolean }>();
  for (const c of matched) {
    const key =
      group === 'system' ? `system:${c.systemId}` : c.stack ? `stack:${c.stack}` : 'stack:';
    let entry = groups.get(key);
    if (!entry) {
      const title =
        group === 'system' ? systemName(systems, c.systemId) : (c.stack ?? text.noStack);
      entry = { title, members: [], last: group === 'stack' && !c.stack };
      groups.set(key, entry);
    }
    entry.members.push(c);
  }
  const unhealthyIn = (members: Container[]) =>
    members.filter((c) => c.health === 'unhealthy').length;
  const ordered = [...groups.entries()].sort(
    ([, a], [, b]) =>
      Number(a.last) - Number(b.last) ||
      Number(unhealthyIn(b.members) > 0) - Number(unhealthyIn(a.members) > 0) ||
      byName(a.title, b.title),
  );
  const items: ListItem[] = [];
  for (const [key, entry] of ordered) {
    items.push({
      kind: 'group',
      key: `group:${key}`,
      title: entry.title,
      count: entry.members.length,
      unhealthy: unhealthyIn(entry.members),
    });
    for (const c of entry.members) items.push(row(c));
  }
  return { items, matched: matched.length };
}

const HEALTH_SUFFIX = /\s*\((healthy|unhealthy|health: starting)\)\s*$/i;

/** Status in words for a row: the health check result, then Docker's own words. */
export function statusWords(container: Container): string {
  const health = text.health[container.health];
  const docker = container.status.replace(HEALTH_SUFFIX, '').trim();
  const state = docker || text.state[container.state];
  return health ? `${health} · ${state}` : state;
}

export type RowTone = 'down' | 'attention' | 'normal';

export function toneOf(container: Container): RowTone {
  if (container.health === 'unhealthy') return 'down';
  if (
    container.health === 'starting' ||
    container.state === 'restarting' ||
    container.state === 'exited' ||
    container.state === 'dead'
  ) {
    return 'attention';
  }
  return 'normal';
}
