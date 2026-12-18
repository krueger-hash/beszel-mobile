import { testContainer } from '@/hub/testing';

import { toLogBlocks, LINES_PER_BLOCK } from './logs';
import { buildList, hasStacks, statusWords, toneOf } from './model';

const systems = { s1: 'pve-main', s2: 'nas-01' };

const web = testContainer({
  id: 'web',
  name: 'web',
  image: 'nginx:1.27',
  systemId: 's1',
  cpuPercent: 5,
  memoryBytes: 100,
  networkBytesPerSecond: 10,
});
const db = testContainer({
  id: 'db',
  name: 'Postgres',
  image: 'postgres:16',
  systemId: 's2',
  cpuPercent: 40,
  memoryBytes: 900,
  networkBytesPerSecond: null,
  stack: 'data',
});
const sick = testContainer({
  id: 'sick',
  name: 'zz-app',
  image: 'ghcr.io/acme/app',
  systemId: 's1',
  health: 'unhealthy',
  status: 'Up 2 hours (unhealthy)',
  cpuPercent: 1,
  memoryBytes: 1,
  networkBytesPerSecond: 1,
});
const all = [web, db, sick];

const ids = (list: ReturnType<typeof buildList>) =>
  list.items.map((item) => (item.kind === 'group' ? `[${item.title}]` : item.id));

describe('searching', () => {
  it('matches every word in name, image or system name, ignoring case', () => {
    expect(
      ids(buildList(all, systems, { query: 'POSTGRES', sort: 'name', group: 'none' })),
    ).toEqual(['db']);
    expect(ids(buildList(all, systems, { query: 'nginx', sort: 'name', group: 'none' }))).toEqual([
      'web',
    ]);
    expect(
      ids(buildList(all, systems, { query: 'pve  acme', sort: 'name', group: 'none' })),
    ).toEqual(['sick']);
    expect(buildList(all, systems, { query: 'nothing', sort: 'name', group: 'none' }).matched).toBe(
      0,
    );
  });

  it('matches stack names', () => {
    expect(ids(buildList(all, systems, { query: 'data', sort: 'name', group: 'none' }))).toEqual([
      'db',
    ]);
  });
});

describe('sorting', () => {
  it('puts unhealthy containers first, then sorts by the chosen value', () => {
    expect(ids(buildList(all, systems, { query: '', sort: 'name', group: 'none' }))).toEqual([
      'sick',
      'db',
      'web',
    ]);
    expect(ids(buildList(all, systems, { query: '', sort: 'cpu', group: 'none' }))).toEqual([
      'sick',
      'db',
      'web',
    ]);
    expect(ids(buildList(all, systems, { query: '', sort: 'memory', group: 'none' }))).toEqual([
      'sick',
      'db',
      'web',
    ]);
    // Unknown values go last.
    expect(ids(buildList(all, systems, { query: '', sort: 'network', group: 'none' }))).toEqual([
      'sick',
      'web',
      'db',
    ]);
  });
});

describe('grouping', () => {
  it('groups by system, with groups holding unhealthy containers first', () => {
    const list = buildList(all, systems, { query: '', sort: 'name', group: 'system' });
    expect(ids(list)).toEqual(['[pve-main]', 'sick', 'web', '[nas-01]', 'db']);
    expect(list.items[0]).toMatchObject({ count: 2, unhealthy: 1 });
  });

  it('groups by stack, with containers outside any stack last', () => {
    expect(ids(buildList(all, systems, { query: '', sort: 'name', group: 'stack' }))).toEqual([
      '[data]',
      'db',
      '[No stack]',
      'sick',
      'web',
    ]);
    expect(hasStacks(all)).toBe(true);
    expect(hasStacks([web, sick])).toBe(false);
  });
});

describe('words', () => {
  it('says the health in words next to Docker’s status', () => {
    expect(statusWords(sick)).toBe('Unhealthy · Up 2 hours');
    expect(statusWords(web)).toBe('Up 3 days');
    expect(statusWords(testContainer({ status: '', state: 'exited' }))).toBe('Stopped');
    expect(toneOf(sick)).toBe('down');
    expect(toneOf(testContainer({ health: 'starting' }))).toBe('attention');
    expect(toneOf(web)).toBe('normal');
  });
});

describe('logs', () => {
  it('splits long logs into blocks of whole lines', () => {
    const lines = Array.from({ length: LINES_PER_BLOCK * 2 + 3 }, (_, i) => `line ${i}`);
    const { blocks, lines: count } = toLogBlocks(lines.join('\n') + '\n');
    expect(count).toBe(lines.length);
    expect(blocks).toHaveLength(3);
    expect(blocks[2]!.text).toBe(lines.slice(-3).join('\n'));
    expect(toLogBlocks('')).toEqual({ blocks: [], lines: 0 });
  });
});
