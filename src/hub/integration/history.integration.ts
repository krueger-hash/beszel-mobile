/**
 * Chart history against the demo hub (tools/demo-hub), with the production transport.
 * Read-only. Run with `bun run test:hub`.
 */
import { createHistory } from '../history';
import { createHub } from '../hub';
import { RANGE_SPECS } from '../history-records';
import { productionTransport } from '../rn-transport';
import { FakeAppState, MemorySecrets, MemoryStorage } from '../testing/memory';
import { NodeXMLHttpRequest } from './node-xhr';

const ADDRESS = process.env.DEMO_HUB_URL ?? 'http://127.0.0.1:8090';

(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = NodeXMLHttpRequest;

async function waitFor(what: string, condition: () => boolean, timeoutMs = 20_000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function connected() {
  const storage = new MemoryStorage();
  let n = 0;
  const hub = createHub({
    transport: productionTransport,
    storage,
    secrets: new MemorySecrets(),
    appState: new FakeAppState('active'),
    scheduleFrame(callback) {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => `ih${++n}`,
  });
  const stop = hub.start();
  for (let attempt = 0; ; attempt++) {
    const result = await hub.signIn({
      address: ADDRESS,
      email: 'readonly@example.com',
      password: 'demo-password',
      allowInsecure: true,
    });
    if (result.status === 'signedIn') break;
    if (result.status !== 'failed' || result.problem !== 'rateLimited' || attempt === 5) {
      throw new Error(`Sign-in failed: ${JSON.stringify(result)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
  await waitFor('live connection', () => hub.getState().connection === 'live');
  const pve = Object.values(hub.getState().systems).find((s) => s.name === 'pve-main')!;
  const history = createHistory({ core: hub, now: () => Date.now() });
  return { hub, stop, pve, history, storage };
}

it('loads every chart time range of pve-main with its data', async () => {
  const { stop, pve, history, storage } = await connected();
  try {
    const ranges = ['1h', '12h', '24h', '1w', '30d'] as const;
    for (const range of ranges) {
      const watch = history.watch(pve.id, range, () => {});
      await waitFor(`${range} history`, () => watch.current().status === 'ready');
      const { stats, containers } = watch.current();
      // The demo data may have gaps, so only bounds: some records, all inside the range.
      expect(stats.length).toBeGreaterThan(0);
      expect(stats.length).toBeLessThanOrEqual(RANGE_SPECS[range].cap);
      expect(Date.now() - stats[0]!.time).toBeLessThanOrEqual(RANGE_SPECS[range].span);
      const last = stats.at(-1)!;
      expect(last.cpuPercent).not.toBeNull();
      expect(last.memory!.totalBytes).toBe(128 * 1024 ** 3);
      expect(Object.keys(last.temperatures ?? {}).length).toBeGreaterThan(0);
      expect(Object.keys(last.gpus ?? {})).toHaveLength(1);
      expect(Object.keys(last.extraDisks ?? {})).toEqual(expect.arrayContaining(['vm-images']));
      expect(Object.keys(containers.at(-1)!.containers).length).toBe(14);
      watch.stop();
    }
    expect([...storage.data.keys()].filter((k) => k.includes('.history.'))).not.toHaveLength(0);
  } finally {
    history.dispose();
    stop();
  }
});

it('streams the 1 minute range through rt_metrics and stops when unwatched', async () => {
  const { stop, pve, history } = await connected();
  try {
    const watch = history.watch(pve.id, '1m', () => {});
    await waitFor('three live points', () => watch.current().stats.length >= 3, 15_000);
    expect(watch.current().stats.at(-1)!.cpuPercent).not.toBeNull();
    // The hub sends a point about every second while watched...
    const watched = history.peek(pve.id, '1m').stats.length;
    await waitFor(
      'more live points',
      () => history.peek(pve.id, '1m').stats.length > watched,
      5_000,
    );
    watch.stop();
    // ...and none once nobody watches; the kept entry would show any that still arrive.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const count = history.peek(pve.id, '1m').stats.length;
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(history.peek(pve.id, '1m').stats.length).toBe(count);
  } finally {
    history.dispose();
    stop();
  }
});
