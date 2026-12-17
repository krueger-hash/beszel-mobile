/**
 * Runs the hub module against the demo hub in tools/demo-hub with the production
 * transport: fetch for requests and react-native-sse (over a Node XHR) for live updates.
 *
 * Read-mostly: the only change is resuming the paused `backup-vps` and pausing it again.
 */
import { createHub, type HubCore } from '../hub';
import { productionTransport } from '../rn-transport';
import { FakeAppState, MemorySecrets, MemoryStorage } from '../testing/memory';
import { NodeXMLHttpRequest } from './node-xhr';

const ADDRESS = process.env.DEMO_HUB_URL ?? 'http://127.0.0.1:8090';
const PASSWORD = 'demo-password';

(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = NodeXMLHttpRequest;

function makeHub() {
  const appState = new FakeAppState('active');
  let n = 0;
  const hub = createHub({
    transport: productionTransport,
    storage: new MemoryStorage(),
    secrets: new MemorySecrets(),
    appState,
    scheduleFrame(callback) {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => `it${++n}`,
  });
  return { hub, appState };
}

async function waitFor(what: string, condition: () => boolean, timeoutMs = 20_000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** PocketBase limits auth requests per address, so wait out a rate limit. */
async function signInPatiently(hub: HubCore, email: string, password = PASSWORD) {
  for (let attempt = 0; ; attempt++) {
    const result = await hub.signIn({ address: ADDRESS, email, password, allowInsecure: true });
    if (result.status !== 'failed' || result.problem !== 'rateLimited' || attempt === 5) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
}

async function signIn(hub: HubCore, email: string) {
  const result = await signInPatiently(hub, email);
  if (result.status !== 'signedIn') throw new Error(`Sign-in failed: ${JSON.stringify(result)}`);
  await waitFor('live connection', () => hub.getState().connection === 'live');
  return result.hub;
}

const systemByName = (hub: HubCore, name: string) =>
  Object.values(hub.getState().systems).find((s) => s.name === name);

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()!();
});

it('checks the address and tells problems apart', async () => {
  const { hub } = makeHub();
  const typed = ADDRESS.replace(/^http:\/\//, '') + '/';
  await expect(hub.checkAddress(typed)).resolves.toMatchObject({
    ok: true,
    url: ADDRESS,
    insecure: true,
    version: expect.stringMatching(/^0\.2\d\./),
  });
  await expect(hub.checkAddress('127.0.0.1:1')).resolves.toEqual({
    ok: false,
    problem: 'unreachable',
  });
  // Plain http needs explicit consent; nothing is sent without it.
  await expect(
    hub.signIn({ address: typed, email: 'demo@example.com', password: PASSWORD }),
  ).resolves.toEqual({ status: 'failed', problem: 'insecure', url: ADDRESS });
  await expect(signInPatiently(hub, 'demo@example.com', 'wrong-password')).resolves.toEqual({
    status: 'failed',
    problem: 'wrongPassword',
  });
});

it('signs in, loads systems with needs-attention, and follows live changes', async () => {
  const admin = makeHub();
  stops.push(admin.hub.start());
  const savedHub = await signIn(admin.hub, 'demo@example.com');
  expect(savedHub).toMatchObject({ role: 'admin', insecure: true, signInRequired: false });

  const state = admin.hub.getState();
  expect(Object.keys(state.systems).length).toBeGreaterThanOrEqual(8);
  expect(systemByName(admin.hub, 'pi-garage')).toMatchObject({
    status: 'down',
    needsAttention: false,
  });
  expect(systemByName(admin.hub, 'nas-01')).toMatchObject({ status: 'up', needsAttention: true });
  expect(systemByName(admin.hub, 'pve-main')).toMatchObject({
    usage: { memoryPercent: expect.any(Number), bandwidthBytesPerSecond: expect.any(Number) },
    uptimeSeconds: expect.any(Number),
    // 0.21.2 keeps these in system_details and leaves the next two out.
    hostname: 'pve-main',
    kernel: expect.any(String),
    cpuModel: expect.any(String),
    cpuCores: expect.any(Number),
    containers: null,
    lastSeenAt: null,
  });
  // Down first, then needing attention.
  expect(state.systemIds[0]).toBe(systemByName(admin.hub, 'pi-garage')!.id);
  expect(state.systemIds[1]).toBe(systemByName(admin.hub, 'nas-01')!.id);

  // A readonly user watches while the admin resumes and pauses a system.
  const viewer = makeHub();
  stops.push(viewer.hub.start());
  const viewerHub = await signIn(viewer.hub, 'readonly@example.com');
  expect(viewerHub.role).toBe('readonly');
  const backup = systemByName(viewer.hub, 'backup-vps')!;
  expect(backup.status).toBe('paused');
  await expect(viewer.hub.pauseSystem(backup.id)).resolves.toEqual({
    ok: false,
    problem: 'forbidden',
  });

  try {
    await expect(admin.hub.resumeSystem(backup.id)).resolves.toEqual({ ok: true });
    await waitFor(
      'live resume event',
      () => systemByName(viewer.hub, 'backup-vps')!.status !== 'paused',
    );
  } finally {
    await expect(admin.hub.pauseSystem(backup.id)).resolves.toEqual({ ok: true });
  }
  await waitFor(
    'live pause event',
    () => systemByName(viewer.hub, 'backup-vps')!.status === 'paused',
  );
});

it('closes the connection in the background and reconnects on return', async () => {
  const { hub, appState } = makeHub();
  stops.push(hub.start());
  await signIn(hub, 'demo@example.com');

  appState.set('background');
  expect(hub.getState().connection).toBe('background');
  appState.set('active');
  await waitFor('live again', () => hub.getState().connection === 'live');
  expect(Object.keys(hub.getState().systems).length).toBeGreaterThanOrEqual(8);
});
