/**
 * Containers against the demo hub (tools/demo-hub), read only. Run with `bun run test:hub`.
 */
import { createContainers } from '../containers';
import { createHub } from '../hub';
import { productionTransport } from '../rn-transport';
import { FakeAppState, MemorySecrets, MemoryStorage } from '../testing/memory';
import { NodeXMLHttpRequest } from './node-xhr';

const ADDRESS = process.env.DEMO_HUB_URL ?? 'http://127.0.0.1:8090';

(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = NodeXMLHttpRequest;

it('reads containers, their details and history from the demo hub', async () => {
  const storage = new MemoryStorage();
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
    createId: () => 'containers-it',
  });
  const stop = hub.start();
  const containers = createContainers({ core: hub, storage, now: () => Date.now() });
  try {
    let signedIn = await hub.signIn({
      address: ADDRESS,
      email: 'readonly@example.com',
      password: 'demo-password',
      allowInsecure: true,
    });
    for (
      let i = 0;
      signedIn.status === 'failed' && signedIn.problem === 'rateLimited' && i < 5;
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      signedIn = await hub.signIn({
        address: ADDRESS,
        email: 'readonly@example.com',
        password: 'demo-password',
        allowInsecure: true,
      });
    }
    expect(signedIn.status).toBe('signedIn');

    await containers.refresh();
    const state = containers.getState();
    expect(state.loaded).toBe(true);
    const all = Object.values(state.containers);
    // pve-main alone has 14 containers, one of them unhealthy.
    expect(all.length).toBeGreaterThanOrEqual(14);
    expect(all.some((c) => c.health === 'unhealthy')).toBe(true);
    for (const c of all) {
      expect(c.id).toMatch(/^[0-9a-f]{12}$/);
      expect(c.state).not.toBe('unknown');
      expect(c.memoryBytes).toBeGreaterThan(0);
    }

    const postgres = all.find((c) => c.name === 'postgres') ?? all[0]!;
    const info = await containers.fetchInfo(postgres);
    expect(info).toMatchObject({
      ok: true,
      data: { fullId: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    const logs = await containers.fetchLogs(postgres);
    expect(logs.ok && logs.data.text.length > 0).toBe(true);
    expect(logs.ok && logs.data.text.includes('\u001b')).toBe(false);

    const history = await containers.loadHistory(postgres, '24h');
    expect(history.ok).toBe(true);
    if (history.ok) {
      expect(history.data.times.length).toBeGreaterThan(10);
      expect(history.data.cpuPercent.filter((v) => v !== null).length).toBeGreaterThan(10);
    }
  } finally {
    containers.dispose();
    stop();
  }
});
