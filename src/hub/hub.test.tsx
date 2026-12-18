import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { createHub, type HubCore } from './hub';
import { CONNECT_TIMEOUT_MS, SILENCE_LIMIT_MS } from './realtime';
import type { SystemDetailsRecord, SystemRecord } from './records';
import { CONNECT_GRACE_MS, HEALTHY_AFTER_MS, type Feed, type RecordEvent } from './session';
import { FakeNetwork, type FakeHub } from './testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from './testing/memory';

const HOME = 'https://home.example.com';
const WORK = 'http://192.168.1.10:8090';

/** A system record as a 0.21.2 hub sends it: no ls or cn, static facts in system_details. */
function system(id: string, name: string, extra: Partial<SystemRecord> = {}): SystemRecord {
  return {
    id,
    name,
    host: '10.0.0.1',
    port: '45876',
    status: 'up',
    info: {
      u: 3600,
      cpu: 10,
      mp: 40,
      dp: 50,
      t: 8,
      v: '0.21.2',
      bb: 2048,
      la: [0.5, 0.4, 0.3],
    },
    ...extra,
  };
}

function details(systemId: string, extra: Partial<SystemDetailsRecord> = {}): SystemDetailsRecord {
  return {
    id: systemId,
    system: systemId,
    hostname: `${systemId}-host`,
    kernel: '6.1.0-28-amd64',
    cores: 4,
    threads: 8,
    cpu: 'Intel(R) Core(TM) i3-N305',
    os: 0,
    os_name: 'Debian GNU/Linux 12 (bookworm)',
    ...extra,
  };
}

let ids = 0;

function setup(
  options: { storage?: MemoryStorage; secrets?: MemorySecrets; network?: FakeNetwork } = {},
) {
  const network = options.network ?? new FakeNetwork();
  const home = network.hubs.get(HOME) ?? network.addHub(HOME);
  if (home.users.size === 0) {
    home.addUser({ email: 'me@example.com', password: 'secret' });
    home.addUser({ email: 'viewer@example.com', password: 'secret', role: 'readonly' });
  }
  const storage = options.storage ?? new MemoryStorage();
  const secrets = options.secrets ?? new MemorySecrets();
  const appState = new FakeAppState('active');
  const hub = createHub({
    transport: network,
    storage,
    secrets,
    appState,
    scheduleFrame(callback) {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => `h${++ids}`,
  });
  return { hub, network, home, storage, secrets, appState };
}

/** Lets pending promises, one frame and any short timers run. */
async function settle(ms = 20) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function signInAndConnect(hub: HubCore, fake: FakeHub, email = 'me@example.com') {
  const stop = hub.start();
  const result = await hub.signIn({
    address: fake.url,
    email,
    password: 'secret',
    allowInsecure: fake.url.startsWith('http:'),
  });
  if (result.status !== 'signedIn') throw new Error(`sign-in failed: ${JSON.stringify(result)}`);
  await settle();
  fake.connectStreams();
  await settle();
  return { stop, savedHub: result.hub };
}

const count = (fake: FakeHub, line: string) => fake.log.filter((l) => l === line).length;
const SYSTEMS = 'GET /api/collections/systems/records';
const STREAM = 'STREAM /api/realtime';

/** Secret storage whose writes can be held, to race them against other actions. */
class SlowSecrets extends MemorySecrets {
  holdSets = false;
  heldSets: (() => void)[] = [];
  override async set(key: string, value: string) {
    if (this.holdSets) await new Promise<void>((resolve) => this.heldSets.push(resolve));
    return super.set(key, value);
  }
  release() {
    this.holdSets = false;
    for (const resolve of this.heldSets.splice(0)) resolve();
  }
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('checking an address', () => {
  it('normalises typed addresses and prefers https', async () => {
    const { hub, network } = setup();
    network.addHub('https://beszel.example.com');
    network.addHub('http://192.168.1.10:8090');
    network.addHub('https://example.com/beszel');

    await expect(hub.checkAddress('  Beszel.Example.com/ ')).resolves.toEqual({
      ok: true,
      url: 'https://beszel.example.com',
      insecure: false,
      version: '0.21.2',
    });
    await expect(hub.checkAddress('192.168.1.10:8090/')).resolves.toMatchObject({
      ok: true,
      url: 'http://192.168.1.10:8090',
      insecure: true,
    });
    await expect(hub.checkAddress('https://example.com/beszel/')).resolves.toMatchObject({
      ok: true,
      url: 'https://example.com/beszel',
    });
  });

  it('tells apart invalid, unreachable, not Beszel and too old', async () => {
    const { hub, network } = setup();
    network.addHub('https://other.example.com').isBeszel = false;
    network.addHub('https://old.example.com').version = '0.18.4';

    await expect(hub.checkAddress('ftp://x.example.com')).resolves.toEqual({
      ok: false,
      problem: 'invalid',
    });
    await expect(hub.checkAddress('')).resolves.toMatchObject({ problem: 'invalid' });
    await expect(hub.checkAddress('nowhere.example.com')).resolves.toEqual({
      ok: false,
      problem: 'unreachable',
    });
    await expect(hub.checkAddress('other.example.com')).resolves.toMatchObject({
      ok: false,
      problem: 'notBeszel',
    });
    await expect(hub.checkAddress('old.example.com')).resolves.toEqual({
      ok: false,
      problem: 'tooOld',
      url: 'https://old.example.com',
      version: '0.18.4',
    });
  });
});

describe('signing in', () => {
  it('reports a wrong password, a rate limit and an unreachable hub distinctly', async () => {
    const { hub, home } = setup();
    await expect(
      hub.signIn({ address: HOME, email: 'me@example.com', password: 'nope' }),
    ).resolves.toEqual({ status: 'failed', problem: 'wrongPassword' });

    home.rateLimited = true;
    await expect(
      hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' }),
    ).resolves.toEqual({ status: 'failed', problem: 'rateLimited' });

    home.reachable = false;
    await expect(
      hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' }),
    ).resolves.toEqual({ status: 'failed', problem: 'unreachable' });
    expect(hub.getState().hubs).toEqual([]);
  });

  it('never sends a password over plain http unless allowed, nor downgrades from https', async () => {
    const { hub, network } = setup();
    const lan = network.addHub('http://lan.example.com');
    lan.addUser({ email: 'me@example.com', password: 'secret' });
    const credentials = { email: 'me@example.com', password: 'secret' };

    await expect(hub.signIn({ address: 'lan.example.com', ...credentials })).resolves.toEqual({
      status: 'failed',
      problem: 'insecure',
      url: 'http://lan.example.com',
    });
    await expect(
      hub.signIn({ address: 'https://lan.example.com', ...credentials, allowInsecure: true }),
    ).resolves.toEqual({ status: 'failed', problem: 'unreachable' });
    expect(lan.log.filter((l) => l.includes('auth-with-password'))).toEqual([]);

    const allowed = await hub.signIn({
      address: 'http://lan.example.com',
      ...credentials,
      allowInsecure: true,
    });
    expect(allowed).toMatchObject({ status: 'signedIn', hub: { insecure: true } });
  });

  it('asks for the emailed code as a second step when the hub requires it', async () => {
    const { hub, home, secrets, storage } = setup();
    home.addUser({ email: 'mfa@example.com', password: 'secret', mfa: true });

    const first = await hub.signIn({ address: HOME, email: 'mfa@example.com', password: 'secret' });
    expect(first.status).toBe('codeRequired');
    if (first.status !== 'codeRequired') return;
    expect(home.log).toContain('POST /api/collections/users/request-otp');

    await expect(hub.submitCode(first.challenge, '000000')).resolves.toEqual({
      status: 'failed',
      problem: 'wrongCode',
    });

    const resent = await hub.resendCode(first.challenge);
    expect(resent.ok).toBe(true);
    if (!resent.ok) return;
    const done = await hub.submitCode(resent.challenge, ' 123456 ');
    expect(done).toMatchObject({
      status: 'signedIn',
      hub: { url: HOME, email: 'mfa@example.com', role: 'admin', version: '0.21.2' },
    });
    if (done.status !== 'signedIn') return;

    // The token is in the secret store only.
    expect(secrets.data.get(`hub.${done.hub.id}.token`)).toMatch(/^token/);
    for (const value of storage.data.values()) expect(value).not.toMatch(/token\d/);
  });

  it('removes the saved hub a sign-in replaces when it ends on another user', async () => {
    const { hub, secrets } = setup();
    const first = await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    if (first.status !== 'signedIn') throw new Error('sign-in failed');
    const other = await hub.signIn({
      address: HOME,
      email: 'viewer@example.com',
      password: 'secret',
      replaces: first.hub.id,
    });
    if (other.status !== 'signedIn') throw new Error('sign-in failed');
    expect(hub.getState().hubs.map((h) => h.id)).toEqual([other.hub.id]);
    expect(hub.getState().activeHubId).toBe(other.hub.id);
    expect(secrets.data.has(`hub.${first.hub.id}.token`)).toBe(false);
  });

  it('keeps the saved hub a sign-in renews for the same user', async () => {
    const { hub } = setup();
    const first = await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    if (first.status !== 'signedIn') throw new Error('sign-in failed');
    const again = await hub.signIn({
      address: HOME,
      email: 'me@example.com',
      password: 'secret',
      replaces: first.hub.id,
    });
    expect(again).toMatchObject({ status: 'signedIn', hub: { id: first.hub.id } });
    expect(hub.getState().hubs).toHaveLength(1);
  });

  it('carries the replaced hub through the code step', async () => {
    const { hub, home } = setup();
    home.addUser({ email: 'mfa@example.com', password: 'secret', mfa: true });
    const first = await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    if (first.status !== 'signedIn') throw new Error('sign-in failed');
    const step = await hub.signIn({
      address: HOME,
      email: 'mfa@example.com',
      password: 'secret',
      replaces: first.hub.id,
    });
    if (step.status !== 'codeRequired') throw new Error('expected a code step');
    const resent = await hub.resendCode(step.challenge);
    if (!resent.ok) throw new Error('resend failed');
    const done = await hub.submitCode(resent.challenge, '123456');
    if (done.status !== 'signedIn') throw new Error('code failed');
    expect(hub.getState().hubs.map((h) => h.id)).toEqual([done.hub.id]);
  });

  it('refuses a hub that turns out too old once signed in', async () => {
    const { hub, home } = setup();
    home.publicVersion = false;
    home.version = '0.20.1';
    await expect(
      hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' }),
    ).resolves.toEqual({ status: 'failed', problem: 'tooOld', version: '0.20.1' });
    expect(hub.getState().hubs).toEqual([]);
  });
});

describe('live systems', () => {
  it('loads systems with their details, then follows live changes', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    home.addSystem(system('b', 'beta', { status: 'down' }));
    home.details.set('a', details('a'));
    await signInAndConnect(hub, home);

    const state = hub.getState();
    expect(state.connection).toBe('live');
    expect(state.systemIds).toEqual(['b', 'a']);
    expect(state.systems.a).toMatchObject({
      name: 'alpha',
      status: 'up',
      usage: { cpuPercent: 10, memoryPercent: 40, diskPercent: 50, bandwidthBytesPerSecond: 2048 },
      uptimeSeconds: 3600,
      hostname: 'a-host',
      kernel: '6.1.0-28-amd64',
      cpuModel: 'Intel(R) Core(TM) i3-N305',
      cpuCores: 4,
      cpuThreads: 8,
      os: 'linux',
      osName: 'Debian GNU/Linux 12 (bookworm)',
      // Released hubs do not send these.
      containers: null,
      lastSeenAt: null,
    });

    home.emit('systems', 'update', system('a', 'alpha', { info: { cpu: 90, mp: 41, dp: 50 } }));
    home.emit('systems', 'create', system('c', 'gamma'));
    home.emit('systems', 'delete', system('b', 'beta'));
    home.emit('system_details', 'update', details('a', { hostname: 'renamed' }));
    await settle();
    expect(hub.getState().systems.a).toMatchObject({
      usage: { cpuPercent: 90 },
      hostname: 'renamed',
    });
    expect(hub.getState().systemIds).toEqual(['a', 'c']);
  });

  it('reads fields that newer hubs add, and info as a fallback for details', async () => {
    const { hub, home } = setup();
    home.addSystem(
      system('n', 'newer', {
        info: { cpu: 1, mp: 2, dp: 3, ls: 1_700_000_000, cn: [3, 1], h: 'from-info', c: 2 },
      }),
    );
    await signInAndConnect(hub, home);
    expect(hub.getState().systems.n).toMatchObject({
      lastSeenAt: 1_700_000_000_000,
      containers: { running: 3, withIssues: 1 },
      hostname: 'from-info',
      cpuCores: 2,
    });
  });

  it('maps deprecated fields away', async () => {
    const { hub, home } = setup();
    home.addSystem(system('old', 'old agent', { info: { cpu: 1, mp: 2, dp: 3, b: 1.5, os: 2 } }));
    home.addSystem(system('new', 'new agent', { info: { cpu: 1, mp: 2, dp: 3, b: 9, bb: 100 } }));
    await signInAndConnect(hub, home);

    const { systems } = hub.getState();
    expect(systems.old!.usage.bandwidthBytesPerSecond).toBe(1.5 * 1024 * 1024);
    expect(systems.old!.os).toBe('windows');
    expect(systems.new!.usage.bandwidthBytesPerSecond).toBe(100);
    expect(systems.old).not.toHaveProperty('info');
  });

  it('keeps a change that arrives between subscribing and loading', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    hub.start();
    await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    const held = home.hold(SYSTEMS);
    await settle();
    home.connectStreams();
    await settle();
    expect(held).toHaveLength(1);

    // The system goes down after the hub received the subscription but before the load
    // answers; the load still shows it up.
    home.emit('systems', 'update', system('a', 'alpha', { status: 'down' }));
    home.stopHolding();
    held[0]!.release();
    await settle();
    expect(hub.getState().systems.a!.status).toBe('down');
  });

  it('commits a burst of updates from 100 systems at most once per frame', async () => {
    const { hub, home } = setup();
    for (let i = 0; i < 100; i++) home.addSystem(system(`s${i}`, `system ${i}`));
    await signInAndConnect(hub, home);

    const commits = jest.fn();
    hub.subscribe(commits);
    for (let i = 0; i < 100; i++) {
      home.emit(
        'systems',
        'update',
        system(`s${i}`, `system ${i}`, { info: { cpu: 50 + (i % 7) } }),
      );
    }
    await settle(16);
    expect(commits).toHaveBeenCalledTimes(1);
    expect(hub.getState().systems.s3!.usage.cpuPercent).toBe(53);
  });

  it('re-renders only the card of the system that changed', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    home.addSystem(system('b', 'beta'));
    await signInAndConnect(hub, home);

    const renders: Record<string, number> = { list: 0, a: 0, b: 0 };
    function Card({ id }: { id: string }) {
      renders[id]!++;
      const memory = hub.useSystem(id, (s) => s?.usage.memoryPercent);
      return <Text>{`${id}:${memory}`}</Text>;
    }
    function List() {
      renders.list!++;
      const systemIds = hub.useSystemIds();
      return systemIds.map((id) => <Card key={id} id={id} />);
    }
    const screen = await render(<List />);
    expect(screen.getByText('a:40')).toBeTruthy();
    const before = { ...renders };

    home.emit('systems', 'update', system('a', 'alpha', { info: { cpu: 10, mp: 77, dp: 50 } }));
    await settle();
    expect(screen.getByText('a:77')).toBeTruthy();
    expect(renders.a).toBe(before.a! + 1);
    expect(renders.b).toBe(before.b);
    expect(renders.list).toBe(before.list);
  });

  it('marks a system as needing attention while one of my alerts is active', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    home.addSystem(system('b', 'beta'));
    home.addSystem(system('d', 'delta', { status: 'down' }));
    home.alerts.set('x', { id: 'x', name: 'Status', system: 'd', triggered: true, user: 'u1' });
    home.alerts.set('o', { id: 'o', name: 'CPU', system: 'a', triggered: true, user: 'u2' });
    await signInAndConnect(hub, home);

    expect(hub.getState().systems.a!.needsAttention).toBe(false); // someone else's alert
    expect(hub.getState().systems.d).toMatchObject({ needsAttention: false, activeAlertCount: 1 });

    home.emit('alerts', 'update', { id: 'm', name: 'Memory', system: 'b', triggered: true });
    await settle();
    expect(hub.getState().systems.b!.needsAttention).toBe(true);
    expect(hub.getState().systemIds).toEqual(['d', 'b', 'a']);

    home.emit('alerts', 'update', { id: 'm', name: 'Memory', system: 'b', triggered: false });
    await settle();
    expect(hub.getState().systems.b!.needsAttention).toBe(false);
    expect(hub.getState().systemIds).toEqual(['d', 'a', 'b']);
  });

  it('holds every loaded value by the time it reports live', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    home.alerts.set('x', { id: 'x', name: 'Disk', system: 'a', triggered: true, user: 'u1' });
    let seenLive = false;
    let atLive: boolean | undefined;
    hub.subscribe((state) => {
      if (state.connection === 'live' && !seenLive) {
        seenLive = true;
        atLive = state.systems.a?.needsAttention;
      }
    });
    await signInAndConnect(hub, home);
    expect(atLive).toBe(true);
  });

  it('keeps the last systems with their age readable synchronously at start', async () => {
    const storage = new MemoryStorage();
    const secrets = new MemorySecrets();
    const first = setup({ storage, secrets });
    first.home.addSystem(system('a', 'alpha'));
    first.home.details.set('a', details('a'));
    const { stop } = await signInAndConnect(first.hub, first.home);
    const savedAt = Date.now();
    first.appState.set('background');
    stop();

    jest.advanceTimersByTime(60_000);
    const second = setup({ storage, secrets, network: first.network });
    const state = second.hub.getState();
    expect(state.systems.a).toMatchObject({ name: 'alpha', hostname: 'a-host' });
    expect(state.dataTime).toBe(savedAt);
    expect(state.connection).toBe('connecting');
  });

  it('pauses and resumes systems when the role allows it', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);

    let canPause: boolean | undefined;
    function Probe() {
      canPause = hub.useCanPauseSystems();
      return null;
    }
    await render(<Probe />);
    expect(canPause).toBe(true);

    await expect(hub.pauseSystem('a')).resolves.toEqual({ ok: true });
    await settle();
    expect(hub.getState().systems.a!.status).toBe('paused');
    await expect(hub.resumeSystem('a')).resolves.toEqual({ ok: true });
    await settle();
    expect(hub.getState().systems.a!.status).toBe('pending');
    await expect(hub.pauseSystem('missing')).resolves.toEqual({ ok: false, problem: 'notFound' });
  });

  it('does not let a readonly user pause', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home, 'viewer@example.com');
    let canPause: boolean | undefined;
    function Probe() {
      canPause = hub.useCanPauseSystems();
      return null;
    }
    await render(<Probe />);
    expect(canPause).toBe(false);
    await expect(hub.pauseSystem('a')).resolves.toEqual({ ok: false, problem: 'forbidden' });
    expect(home.log.filter((l) => l.startsWith('PATCH'))).toEqual([]);
  });
});

describe('connection problems', () => {
  it('stays signed in while unreachable, and says unreachable after repeated failures', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);

    home.reachable = false;
    home.dropStreams('error');
    await settle(500);
    expect(hub.getState().connection).toBe('reconnecting');
    await settle(10_000);
    expect(hub.getState().connection).toBe('unreachable');
    expect(hub.getState().hubs[0]!.signInRequired).toBe(false);
    expect(hub.getState().systems.a).toBeDefined();

    home.reachable = true;
    hub.refresh();
    await settle();
    home.connectStreams();
    await settle();
    expect(hub.getState().connection).toBe('live');
  });

  it('needs repeated failures to say unreachable after returning from the background', async () => {
    const { hub, home, appState } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);

    appState.set('background');
    await settle();
    home.reachable = false; // the network is not ready yet when the app returns
    appState.set('active');
    await settle(500);
    expect(hub.getState().connection).toBe('reconnecting');
    await settle(10_000);
    expect(hub.getState().connection).toBe('unreachable');
  });

  it('says unreachable at once for a hub not reached in this session', async () => {
    const { hub, home } = setup();
    hub.start();
    await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    home.reachable = false;
    await settle(CONNECT_GRACE_MS + 100);
    expect(hub.getState().connection).toBe('unreachable');
  });

  it('shows data soon and says polling when live updates cannot be established', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    hub.start();
    await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });

    // A proxy buffers the stream: PB_CONNECT never comes, the data loads anyway.
    await settle(CONNECT_GRACE_MS + 100);
    expect(count(home, SYSTEMS)).toBe(1);
    expect(hub.getState().systems.a).toBeDefined();
    expect(hub.getState().connection).toBe('polling');

    // The watchdog gives up on the stream; the next attempt opens another one.
    await settle(CONNECT_TIMEOUT_MS);
    expect(home.streams[0]!.open).toBe(false);
    expect(count(home, STREAM)).toBe(2);
    expect(hub.getState().connection).toBe('polling');

    home.systems.set('a', system('a', 'alpha', { status: 'down' }));
    await settle(CONNECT_GRACE_MS + 2_000);
    expect(count(home, SYSTEMS)).toBe(2);
    expect(hub.getState().systems.a!.status).toBe('down');
    expect(hub.getState().connection).toBe('polling');
  });

  it('loads again once a slow live connection opens, and keeps its changes', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    hub.start();
    await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    await settle(CONNECT_GRACE_MS + 100);
    expect(count(home, SYSTEMS)).toBe(1);

    home.log.length = 0;
    home.connectStreams();
    await settle();
    expect(home.log.slice(0, 2)).toEqual(['POST /api/realtime', SYSTEMS]);
    expect(hub.getState().connection).toBe('live');
    home.emit('systems', 'update', system('a', 'alpha', { status: 'down' }));
    await settle();
    expect(hub.getState().systems.a!.status).toBe('down');
  });

  it('treats a stream that stays silent past the hub idle limit as ended', async () => {
    const { hub, home } = setup();
    await signInAndConnect(hub, home);
    expect(count(home, STREAM)).toBe(1);

    await settle(SILENCE_LIMIT_MS + 100);
    expect(count(home, STREAM)).toBe(2);
    home.connectStreams();
    await settle();
    expect(hub.getState().connection).toBe('live');
  });

  it('reconnects at once after a healthy while, but backs off when streams keep closing', async () => {
    const { hub, home } = setup();
    await signInAndConnect(hub, home);
    await settle(HEALTHY_AFTER_MS + 100);

    home.dropStreams('ended');
    await settle();
    expect(count(home, STREAM)).toBe(2);
    home.connectStreams();
    await settle();

    // This one closes right after subscribing: wait before trying again.
    home.dropStreams('ended');
    await settle(500);
    expect(count(home, STREAM)).toBe(2);
    await settle(1_000);
    expect(count(home, STREAM)).toBe(3);
  });

  it('asks to sign in again when the hub rejects the token, keeping cached data', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);

    home.revokeTokens();
    home.dropStreams('error');
    await settle(1_100);
    home.connectStreams();
    await settle();
    const state = hub.getState();
    expect(state.connection).toBe('signInRequired');
    expect(state.hubs[0]!.signInRequired).toBe(true);
    expect(state.systems.a!.name).toBe('alpha');
    expect(home.log).toContain('POST /api/collections/users/auth-refresh');

    // Signing in again clears it and reconnects.
    const again = await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    expect(again.status).toBe('signedIn');
    expect(hub.getState().hubs).toHaveLength(1);
    await settle();
    home.connectStreams();
    await settle();
    expect(hub.getState().connection).toBe('live');
  });

  it('does not sign out when something other than PocketBase refuses the token', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);

    // A proxy in front of a restarting hub.
    home.revokeTokens();
    home.overrides.set('POST /api/collections/users/auth-refresh', {
      kind: 'response',
      status: 404,
      data: null,
      text: '<html>404 Not Found</html>',
    });
    home.dropStreams('error');
    await settle(1_100);
    home.connectStreams();
    await settle();
    expect(hub.getState().hubs[0]!.signInRequired).toBe(false);
    expect(hub.getState().connection).not.toBe('signInRequired');
  });

  it('subscribes first, then loads once, after the live connection drops', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);
    await settle(HEALTHY_AFTER_MS + 100);
    home.log.length = 0;

    home.dropStreams('ended');
    await settle();
    home.connectStreams();
    await settle();
    expect(home.log.slice(0, 3)).toEqual([STREAM, 'POST /api/realtime', SYSTEMS]);
    expect(count(home, SYSTEMS)).toBe(1);
    expect(hub.getState().connection).toBe('live');
  });

  it('closes the connection in the background and loads once on return', async () => {
    const { hub, home, appState } = setup();
    home.addSystem(system('a', 'alpha'));
    await signInAndConnect(hub, home);

    appState.set('background');
    await settle();
    expect(home.openStreams()).toHaveLength(0);
    expect(hub.getState().connection).toBe('background');

    home.addSystem(system('n', 'new while away'));
    home.log.length = 0;
    appState.set('active');
    await settle();
    home.connectStreams();
    await settle();
    expect(home.log.slice(0, 3)).toEqual([STREAM, 'POST /api/realtime', SYSTEMS]);
    expect(count(home, SYSTEMS)).toBe(1);
    expect(hub.getState().systems.n).toBeDefined();
    expect(hub.getState().connection).toBe('live');
  });
});

describe('saved hubs', () => {
  it('ignores a late response from the hub that was switched away from', async () => {
    const { hub, home, network } = setup();
    const work = network.addHub(WORK);
    work.addUser({ email: 'me@example.com', password: 'secret' });
    work.addSystem(system('w', 'work box'));
    home.addSystem(system('h', 'home box'));

    await signInAndConnect(hub, work);
    const workId = hub.getState().activeHubId!;
    await signInAndConnect(hub, home);
    const homeId = hub.getState().activeHubId!;
    expect(hub.getState().systemIds).toEqual(['h']);

    // Switch to work, hold its systems request, switch back to home, then let it answer.
    const held = work.hold(SYSTEMS);
    hub.switchHub(workId);
    expect(hub.getState().systemIds).toEqual(['w']); // cached
    await settle();
    work.connectStreams();
    await settle();
    expect(held).toHaveLength(1);
    work.systems.set('late', system('late', 'late answer'));
    hub.switchHub(homeId);
    expect(hub.getState().systemIds).toEqual(['h']);
    work.stopHolding();
    held[0]!.release();
    await settle();
    home.connectStreams();
    await settle();

    expect(hub.getState().activeHubId).toBe(homeId);
    expect(hub.getState().systemIds).toEqual(['h']);
    expect(hub.getState().systems.late).toBeUndefined();
  });

  it('leaves no token and the active hub alone when a hub is removed while signing in', async () => {
    const secrets = new SlowSecrets();
    const { hub, home, network } = setup({ secrets });
    const work = network.addHub(WORK);
    work.addUser({ email: 'me@example.com', password: 'secret' });
    const { savedHub: workHub } = await signInAndConnect(hub, work);
    const { savedHub: homeHub } = await signInAndConnect(hub, home);

    // Sign in to home again; remove it while its new token is being written.
    secrets.holdSets = true;
    const signingIn = hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    await settle();
    expect(secrets.heldSets).toHaveLength(1);
    await hub.removeHub(homeHub.id);
    expect(hub.getState().activeHubId).toBe(workHub.id);
    await settle();
    work.connectStreams();
    await settle();
    secrets.release();

    await expect(signingIn).resolves.toEqual({ status: 'failed', problem: 'cancelled' });
    await settle();
    expect(hub.getState().activeHubId).toBe(workHub.id);
    expect(hub.getState().connection).toBe('live');
    expect(hub.getState().hubs.map((h) => h.id)).toEqual([workHub.id]);
    expect(secrets.data.has(`hub.${homeHub.id}.token`)).toBe(false);
  });

  it('wipes the token and cached data of a removed hub', async () => {
    const { hub, home, network, storage, secrets } = setup();
    const work = network.addHub(WORK);
    work.addUser({ email: 'me@example.com', password: 'secret' });
    home.addSystem(system('h', 'home box'));
    await signInAndConnect(hub, work);
    const { savedHub } = await signInAndConnect(hub, home);
    await settle(10_000); // cache write

    const hubKeys = () =>
      [...storage.data.keys()].filter((k) => k.startsWith(`hub.${savedHub.id}.`));
    expect(hubKeys()).not.toEqual([]);
    await hub.removeHub(savedHub.id);

    expect(hubKeys()).toEqual([]);
    expect(secrets.data.has(`hub.${savedHub.id}.token`)).toBe(false);
    expect(hub.getState().hubs.map((h) => h.url)).toEqual([WORK]);
    expect(hub.getState().activeHubId).toBe(hub.getState().hubs[0]!.id);
    expect(hub.getState().systems.h).toBeUndefined();
  });
});

describe('feeds for feature modules', () => {
  function countingFeed() {
    const loads: string[] = [];
    const events: RecordEvent[] = [];
    const feed: Feed = {
      name: 'containers',
      async load(ctx) {
        const res = await ctx.request({ path: '/api/beszel/info' });
        if (res.ok) loads.push(ctx.hubId);
        return res.ok ? { ok: true } : res;
      },
      topics: [{ topic: 'containers/*', onEvent: (e) => events.push(e) }],
    };
    return { feed, loads, events };
  }

  it('loads, subscribes, and does both again after a reconnect', async () => {
    const { hub, home } = setup();
    await signInAndConnect(hub, home);

    const { feed, loads, events } = countingFeed();
    hub.attach(feed);
    await settle();
    expect(loads).toHaveLength(1);
    home.emit('containers', 'create', { id: 'c1' });
    expect(events).toEqual([{ action: 'create', record: { id: 'c1' } }]);

    await settle(HEALTHY_AFTER_MS + 100);
    home.dropStreams('ended');
    await settle();
    home.connectStreams();
    await settle();
    expect(loads).toHaveLength(2);
  });

  it('loads a feed attached while the session is still connecting', async () => {
    const { hub, home } = setup();
    hub.start();
    await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    await settle();

    const { feed, loads } = countingFeed();
    hub.attach(feed);
    home.connectStreams();
    await settle();
    expect(loads).toHaveLength(1);
    expect(home.streams[0]!.subscriptions).toContain('containers/*');
  });

  it('detaches from a session created after attaching', async () => {
    const { hub, home } = setup();
    const { feed, loads } = countingFeed();
    const detach = hub.attach(feed);
    await signInAndConnect(hub, home);
    expect(loads).toHaveLength(1);

    detach();
    await settle();
    expect(home.openStreams()[0]!.subscriptions).not.toContain('containers/*');
    await settle(HEALTHY_AFTER_MS + 100);
    home.dropStreams('ended');
    await settle();
    home.connectStreams();
    await settle();
    expect(loads).toHaveLength(1);
  });
  /** A feed whose collection this hub refuses. */
  function refusedFeed(path: string) {
    const events: RecordEvent[] = [];
    let loads = 0;
    const feed: Feed = {
      name: 'refused',
      async load(ctx) {
        const res = await ctx.request({ path });
        if (res.ok) loads++;
        return res.ok ? { ok: true } : res;
      },
      topics: [{ topic: 'refused/*', onEvent: (e) => events.push(e) }],
    };
    return { feed, events, loads: () => loads };
  }

  it('retries a feed the hub refuses with backoff, without holding back the others', async () => {
    const { hub, home } = setup();
    home.addSystem(system('a', 'alpha'));
    const path = '/api/collections/refused/records';
    const refused = refusedFeed(path);
    hub.attach(refused.feed);
    const containers = countingFeed();
    hub.attach(containers.feed);
    await signInAndConnect(hub, home);

    // The others load and go live.
    expect(hub.getState().connection).toBe('live');
    expect(hub.getState().systems.a).toBeDefined();
    expect(containers.loads).toHaveLength(1);
    expect(count(home, `GET ${path}`)).toBe(1);

    // Then the refused one is tried again with growing delays, not in a loop.
    await settle(900);
    expect(count(home, `GET ${path}`)).toBe(1);
    await settle(200);
    expect(count(home, `GET ${path}`)).toBe(2);
    await settle(1_900);
    expect(count(home, `GET ${path}`)).toBe(3);
    expect(hub.getState().connection).toBe('live');

    // Its events are dropped meanwhile, and it works once the hub allows it.
    home.emit('refused', 'create', { id: 'early' });
    home.overrides.set(`GET ${path}`, {
      kind: 'response',
      status: 200,
      data: { items: [] },
      text: '',
    });
    await settle(5_000);
    expect(refused.loads()).toBe(1);
    expect(refused.events).toEqual([]);
    home.emit('refused', 'create', { id: 'late' });
    expect(refused.events).toEqual([{ action: 'create', record: { id: 'late' } }]);
  });

  it('backs off a feed the hub forbids, also from refreshing the token', async () => {
    const { hub, home } = setup();
    const path = '/api/collections/forbidden/records';
    home.overrides.set(`GET ${path}`, {
      kind: 'response',
      status: 403,
      data: { data: {}, message: 'Only superusers can perform this action.', status: 403 },
      text: '',
    });
    hub.attach(refusedFeed(path).feed);
    await signInAndConnect(hub, home);
    await settle(16);
    expect(count(home, `GET ${path}`)).toBe(2); // once, and once after refreshing the token
    expect(count(home, 'POST /api/collections/users/auth-refresh')).toBe(1);
    expect(hub.getState().connection).toBe('live');
  });

  it('stops the topics of a feed detached while it was loading', async () => {
    const { hub, home } = setup();
    const { feed } = countingFeed();
    const detach = hub.attach(feed);
    hub.start();
    await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
    const held = home.hold('GET /api/beszel/info');
    await settle();
    home.connectStreams();
    await settle();
    expect(home.streams[0]!.subscriptions).toContain('containers/*');
    expect(held).toHaveLength(1);

    detach();
    home.stopHolding();
    held[0]!.release();
    await settle();
    expect(hub.getState().connection).toBe('live');
    expect(home.streams[0]!.subscriptions).not.toContain('containers/*');
  });

  it('loads a feed once when another is attached while it loads', async () => {
    const { hub, home } = setup();
    await signInAndConnect(hub, home);
    const held = home.hold('GET /api/beszel/info');
    const first = countingFeed();
    hub.attach(first.feed);
    await settle();
    const second = countingFeed();
    second.feed.topics = [{ topic: 'other/*', onEvent: () => {} }];
    hub.attach(second.feed);
    await settle();
    home.stopHolding();
    for (const h of held.splice(0)) h.release();
    await settle();
    expect(first.loads).toHaveLength(1);
    expect(second.loads).toHaveLength(1);
  });
});
