import { act } from '@testing-library/react-native';

import { createHub } from './hub';
import { RETRY_DELAYS_MS, type Feed } from './session';
import { FakeNetwork } from './testing/fake-hub';
import { FakeAppState, MemorySecrets, MemoryStorage } from './testing/memory';
import type { TransportRequest, TransportResponse } from './transport';

const HOME = 'https://home.example.com';

/** Refuses any subscribe request that contains a topic starting with `refuse`, as a hub does. */
class RefusingNetwork extends FakeNetwork {
  refuse: string | null = null;
  readonly sent: string[][] = [];
  override send(req: TransportRequest): Promise<TransportResponse> {
    if (req.path === '/api/realtime' && req.method === 'POST') {
      const { subscriptions } = req.body as { subscriptions: string[] };
      this.sent.push(subscriptions);
      if (this.refuse && subscriptions.some((s) => s.startsWith(this.refuse!))) {
        return Promise.resolve({
          kind: 'response',
          status: 404,
          data: { status: 404, message: 'Not found.', data: {} },
          text: '',
        });
      }
    }
    return super.send(req);
  }
}

async function settle(ms = 20) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('keeps the connection when the hub refuses a droppable topic, and retries only that topic', async () => {
  const network = new RefusingNetwork();
  const home = network.addHub(HOME);
  home.addUser({ email: 'me@example.com', password: 'secret' });
  const hub = createHub({
    transport: network,
    storage: new MemoryStorage(),
    secrets: new MemorySecrets(),
    appState: new FakeAppState('active'),
    scheduleFrame: (callback) => {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => 'h1',
  });
  hub.start();
  await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
  await settle();
  home.connectStreams();
  await settle();
  expect(hub.getState().connection).toBe('live');

  const feed: Feed = {
    name: 'live metrics',
    load: async () => ({ ok: true }),
    topics: [{ topic: 'refuse_me', droppable: true, onEvent: () => {} }],
  };
  network.refuse = 'refuse_me';
  hub.attach(feed);
  await settle();

  // The refusal leaves the topics the hub already has, so nothing else changes.
  const sends = network.sent.length;
  expect(network.sent.at(-1)).toContain('refuse_me');
  expect(hub.getState().connection).toBe('live');
  expect(home.openStreams()).toHaveLength(1);
  expect(home.openStreams()[0]!.subscriptions).not.toContain('refuse_me');
  expect(home.openStreams()[0]!.subscriptions.some((s) => s.startsWith('systems/*'))).toBe(true);

  // Only the droppable topic is tried again: refused once more, accepted the time after.
  await settle(RETRY_DELAYS_MS[0]);
  expect(network.sent).toHaveLength(sends + 1);
  expect(home.openStreams()[0]!.subscriptions).not.toContain('refuse_me');
  network.refuse = null;
  await settle(RETRY_DELAYS_MS[1]);
  expect(home.openStreams()[0]!.subscriptions).toContain('refuse_me');
  expect(hub.getState().connection).toBe('live');
  expect(home.streams).toHaveLength(1);
});

it('still drops the connection when the hub refuses topics that are not droppable', async () => {
  const network = new RefusingNetwork();
  const home = network.addHub(HOME);
  home.addUser({ email: 'me@example.com', password: 'secret' });
  const hub = createHub({
    transport: network,
    storage: new MemoryStorage(),
    secrets: new MemorySecrets(),
    appState: new FakeAppState('active'),
    scheduleFrame: (callback) => {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => 'h1',
  });
  hub.start();
  await hub.signIn({ address: HOME, email: 'me@example.com', password: 'secret' });
  await settle();
  home.connectStreams();
  await settle();
  network.refuse = 'strict';
  hub.attach({
    name: 'strict',
    load: async () => ({ ok: true }),
    topics: [{ topic: 'strict', onEvent: () => {} }],
  });
  await settle();
  expect(home.openStreams()).toHaveLength(0);
});
