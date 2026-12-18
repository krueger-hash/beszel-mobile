import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { setFormatLocale } from '@/components/format';
import { hubDouble, monitorsDouble, testMonitor, testSavedHub, testSystem } from '@/hub/testing';

import { MonitorDetail } from './monitor-detail';
import { MonitorsScreen } from './monitors-screen';
import { SystemMonitors } from './system-monitors';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useIsFocused: () => true,
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
// Skia needs a GPU; these tests check what the charts say, not what they draw.
jest.mock('@shopify/react-native-skia', () => ({
  loadData: () => new Promise(() => {}),
  Skia: {},
}));
jest.mock('react-native-gesture-handler', () => ({}));

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

const DAY = 86_400_000;

const shop = testMonitor({
  id: 'shop',
  systemId: 's1',
  kind: 'https',
  target: 'https://shop.example.com',
  responseMs: 211.7,
  certificate: { expiresAt: Date.now() + 5 * DAY + 60_000, issuer: 'Demo Issuing CA R3' },
});
const ping = testMonitor({ id: 'ping', systemId: 's1', target: '1.1.1.1', responseMs: 4.41 });
const db = testMonitor({
  id: 'db',
  systemId: 's2',
  kind: 'tcp',
  target: 'db.internal',
  port: 5432,
  status: 'down',
  responseMs: null,
});

beforeEach(() => {
  hubDouble.reset();
  monitorsDouble.reset();
  jest.mocked(router.push).mockClear();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    dataTime: Date.now(),
    systems: [
      testSystem({ id: 's1', name: 'web-fra-1' }),
      testSystem({ id: 's2', name: 'db-host' }),
    ],
  });
  monitorsDouble.set({ loaded: true, dataTime: Date.now(), monitors: [ping, shop, db] });
});

describe('system section', () => {
  it("lists only the system's monitors, problems first, and keeps them live", async () => {
    const view = await render(<SystemMonitors systemId="s1" />);
    expect(monitorsDouble.liveCount()).toBe(1);
    expect(screen.getByRole('header', { name: 'Network monitors' })).toBeOnTheScreen();
    const rows = screen.getAllByRole('button');
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
      expect.stringMatching(/^shop\.example\.com\. HTTPS\. Up · 212 ms\. Expires in 5 days/),
      expect.stringMatching(/^1\.1\.1\.1\. Ping \(ICMP\)\. Up · 4\.41 ms/),
    ]);
    await fireEvent.press(rows[1]!);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/monitor/[id]',
      params: { id: 'ping' },
    });
    await view.unmount();
    expect(monitorsDouble.liveCount()).toBe(0);
  });

  it('says in one line why saved monitors are not updated while the hub is live', async () => {
    monitorsDouble.set({ loaded: false, problem: 'forbidden' });
    await render(<SystemMonitors systemId="s1" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Can't update monitors: your account may not see them. Showing saved values.",
    );
  });

  it('draws nothing for a system without monitors', async () => {
    await render(<SystemMonitors systemId="s3" />);
    expect(screen.queryByText('Network monitors')).toBeNull();
  });
});

describe('all monitors', () => {
  it('lists every monitor with its system, down first', async () => {
    await render(<MonitorsScreen />);
    const rows = screen
      .getAllByRole('button')
      .map((r) => r.props.accessibilityLabel as string | undefined)
      .filter((label) => label && label !== 'Back');
    expect(rows[0]).toMatch(/^db\.internal:5432\. TCP\. Down: no answer\. db-host$/);
    expect(rows[1]).toMatch(/^shop\.example\.com/);
  });

  it('shows saved monitors with their age while the hub cannot be reached', async () => {
    hubDouble.set({ connection: 'unreachable' });
    monitorsDouble.set({ loaded: false, dataTime: Date.now() - 5 * 60_000 });
    await render(<MonitorsScreen />);
    expect(screen.getByText('Saved data from 5 min ago')).toBeOnTheScreen();
    expect(screen.getByText('db.internal:5432')).toBeOnTheScreen();
  });

  it('says when there are none, and when loading failed', async () => {
    monitorsDouble.set({ monitors: [] });
    const view = await render(<MonitorsScreen />);
    expect(screen.getByText('No network monitors')).toBeOnTheScreen();
    await view.unmount();

    monitorsDouble.set({ loaded: false, problem: 'forbidden', dataTime: null });
    await render(<MonitorsScreen />);
    expect(screen.getByText("Can't show network monitors")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(monitorsDouble.calls.map((c) => c.action)).toContain('refresh');
  });

  it('shows loading placeholders before the first answer', async () => {
    monitorsDouble.set({ loaded: false, monitors: [], dataTime: null });
    hubDouble.set({ connection: 'connecting' });
    await render(<MonitorsScreen />);
    expect(screen.getByLabelText('Loading network monitors')).toBeOnTheScreen();
  });
});

describe('monitor detail', () => {
  it('shows target, kind, status, the last hour and a near certificate', async () => {
    await render(<MonitorDetail id="shop" />);
    expect(monitorsDouble.liveCount()).toBe(1);
    expect(screen.getByRole('header', { name: 'shop.example.com' })).toBeOnTheScreen();
    expect(screen.getByText('Up · 212 ms')).toBeOnTheScreen();
    expect(screen.getByText('https://shop.example.com')).toBeOnTheScreen();
    expect(screen.getByText('HTTPS')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'System: web-fra-1' })).toBeOnTheScreen();
    expect(screen.getByText('Expires in 5 days')).toBeOnTheScreen();
    expect(screen.getByText('Demo Issuing CA R3')).toBeOnTheScreen();
    expect(
      screen.getByText('Monitors are added and changed on the web dashboard.'),
    ).toBeOnTheScreen();
  });

  it('loads response time and loss charts for the chosen range', async () => {
    const now = Date.now();
    monitorsDouble.answers.loadHistory = {
      ok: true,
      data: {
        times: [now - 120_000, now - 60_000],
        averageMs: [4, 6],
        minMs: [3, 5],
        maxMs: [5, 9],
        lossPercent: [0, 50],
        loadedAt: now,
      },
    };
    await render(<MonitorDetail id="ping" />);
    expect(monitorsDouble.calls[0]).toEqual({
      action: 'loadHistory',
      args: [{ id: 'ping', systemId: 's1' }, '1h'],
    });
    expect(
      screen.getByRole('image', { name: /^Response time, last hour\. Slowest: lowest 5 ms/ }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('image', { name: /^Packet loss, last hour\. lowest 0%, highest 50%/ }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('tab', { name: 'last minute' })).toBeNull();

    await fireEvent.press(screen.getByRole('tab', { name: 'last week' }));
    expect(monitorsDouble.calls.at(-1)?.args[1]).toBe('1w');
  });

  it('keeps a deleted monitor on screen, marked as gone', async () => {
    await render(<MonitorDetail id="ping" />);
    await act(async () => monitorsDouble.remove('ping'));
    expect(
      screen.getByText('This monitor was deleted. Showing its last values.'),
    ).toBeOnTheScreen();
  });

  it('says when a monitor does not exist', async () => {
    await render(<MonitorDetail id="nope" />);
    expect(screen.getByText('This monitor is gone')).toBeOnTheScreen();
  });
});
