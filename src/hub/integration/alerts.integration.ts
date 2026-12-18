/**
 * Runs the alerts module against the demo hub in tools/demo-hub with the production transport.
 *
 * Reads the demo user's seeded alerts, history and quiet hours. Writes only as the readonly
 * user, whose alerts and quiet hours nobody else sees, and removes everything it adds.
 */
import { createAlerts, type Alerts } from '../alerts/live-alerts';
import type { TimeZone } from '../alerts/quiet-hours';
import { quietHoursSchedule } from '../alerts/quiet-hours';
import { createHub, type HubCore } from '../hub';
import { productionTransport } from '../rn-transport';
import { FakeAppState, MemorySecrets, MemoryStorage } from '../testing/memory';
import { NodeXMLHttpRequest } from './node-xhr';

const ADDRESS = process.env.DEMO_HUB_URL ?? 'http://127.0.0.1:8090';
const PASSWORD = 'demo-password';
const UTC: TimeZone = { offsetMinutes: () => 0 };

(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = NodeXMLHttpRequest;

async function waitFor(what: string, condition: () => boolean, timeoutMs = 20_000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function connect(email: string): Promise<{ hub: HubCore; alerts: Alerts; stop: () => void }> {
  let n = 0;
  const hub = createHub({
    transport: productionTransport,
    storage: new MemoryStorage(),
    secrets: new MemorySecrets(),
    appState: new FakeAppState('active'),
    scheduleFrame(callback) {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => `al${++n}`,
  });
  const alerts = createAlerts(hub, { zone: UTC });
  const stopHub = hub.start();
  // Disposing writes the pending cache at once, so no timer keeps the Jest worker alive.
  const stop = () => {
    alerts.dispose();
    stopHub();
  };
  for (let attempt = 0; ; attempt++) {
    const result = await hub.signIn({
      address: ADDRESS,
      email,
      password: PASSWORD,
      allowInsecure: true,
    });
    if (result.status === 'signedIn') break;
    if (result.status !== 'failed' || result.problem !== 'rateLimited' || attempt === 5) {
      throw new Error(`Sign-in failed: ${JSON.stringify(result)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
  await waitFor('live connection', () => hub.getState().connection === 'live');
  await waitFor('history', () => alerts.snapshot().history.loaded);
  return { hub, alerts, stop };
}

const idOf = (hub: HubCore, name: string) =>
  Object.values(hub.getState().systems).find((s) => s.name === name)!.id;

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()!();
});

it('reads the seeded alerts, history and quiet hours as typed values', async () => {
  const { hub, alerts, stop } = await connect('demo@example.com');
  stops.push(stop);
  const { activeAlerts, history, quietHours } = alerts.snapshot();

  const active = activeAlerts.map((a) => [a.kind, hub.getState().systems[a.systemId]?.name]);
  expect(active[0]).toEqual(['Status', 'pi-garage']); // down first
  expect(active).toEqual(
    expect.arrayContaining([
      ['Disk', 'nas-01'],
      ['StoragePool', 'nas-01'],
    ]),
  );
  for (const a of activeAlerts) expect(a.since).toEqual(expect.any(Number));
  const disk = activeAlerts.find((a) => a.kind === 'Disk')!.alert!;
  expect(disk).toMatchObject({ threshold: 90, active: true });
  expect(disk.durationMinutes).toBeGreaterThan(0);

  const resolved = history.entries.filter((e) => e.resolvedAt !== null);
  expect(resolved.length).toBeGreaterThanOrEqual(5);
  expect(resolved.find((e) => e.kind === 'CPU')).toMatchObject({ systemName: 'db-primary' });
  for (const e of resolved) expect(e.resolvedAt!).toBeGreaterThan(e.startedAt);
  const times = history.entries.map((e) => e.startedAt);
  expect(times).toEqual([...times].sort((a, b) => b - a));

  expect(quietHours.loaded).toBe(true);
  const daily = quietHours.windows.find((w) => w.repeat === 'daily' && w.systemId === null)!;
  const schedule = quietHoursSchedule(daily, Date.now(), UTC);
  expect([schedule.start.hour, schedule.end.hour]).toEqual([23, 7]);
  expect(schedule.crossesMidnight).toBe(true);
});

it('lets a readonly user add, change and remove their own alerts and quiet hours, live', async () => {
  const { hub, alerts, stop } = await connect('readonly@example.com');
  stops.push(stop);
  const systems = [idOf(hub, 'game-01'), idOf(hub, 'mail-relay')];
  const gpu = () =>
    alerts
      .snapshot()
      .alerts.filter((a) => a.kind === 'GPU')
      .map((a) => [a.systemId, a.threshold, a.durationMinutes])
      .sort();
  expect(gpu()).toEqual([]);

  try {
    await expect(
      alerts.saveAlerts({
        kind: 'GPU',
        threshold: 85,
        durationMinutes: 5,
        systemIds: systems,
        overwrite: false,
      }),
    ).resolves.toEqual({ ok: true });
    await waitFor('created alerts', () => gpu().length === 2);
    expect(gpu()).toEqual([...systems].sort().map((id) => [id, 85, 5]));

    await alerts.saveAlerts({
      kind: 'GPU',
      threshold: 60,
      durationMinutes: 30,
      systemIds: [systems[0]!],
      overwrite: true,
    });
    await waitFor('changed alert', () => gpu().some((a) => a[1] === 60));

    const before = alerts.snapshot().quietHours.windows.length;
    const saved = await alerts.saveQuietHours({
      repeat: 'daily',
      systemId: systems[0]!,
      start: { hour: 22, minute: 30 },
      end: { hour: 6, minute: 0 },
    });
    expect(saved).toEqual({ ok: true });
    const window = alerts.snapshot().quietHours.windows.find((w) => w.systemId === systems[0]);
    expect(window).toBeDefined();
    const schedule = quietHoursSchedule(window!, Date.now(), UTC);
    expect([schedule.start.hour, schedule.start.minute, schedule.end.hour]).toEqual([22, 30, 6]);
    await expect(alerts.deleteQuietHours(window!.id)).resolves.toEqual({ ok: true });
    expect(alerts.snapshot().quietHours.windows).toHaveLength(before);
  } finally {
    await alerts.removeAlerts({ kind: 'GPU', systemIds: systems });
  }
  await waitFor('removed alerts', () => gpu().length === 0);
});
