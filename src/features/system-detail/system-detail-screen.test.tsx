import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { setFormatLocale } from '@/components/format';
import { hubDouble, testSavedHub, testSystem } from '@/hub/testing';
import { historyDouble, testStatsPoint } from '@/hub/testing/history';

import { writeRange } from './range-preference';
import { SystemDetailScreen } from './system-detail-screen';

jest.mock('@/hub', () => ({
  ...jest.requireActual('@/hub/testing').mockHubModule(),
  history: jest.requireActual('@/hub/testing/history').historyDouble.history,
}));
// Skia needs a GPU; the charts here are checked by what they say, not what they draw.
jest.mock('@shopify/react-native-skia', () => ({
  loadData: () => new Promise(() => {}),
  Skia: {},
}));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const now = Date.now();
const onBack = jest.fn();

function show(active = true) {
  return render(<SystemDetailScreen systemId="a" active={active} onBack={onBack} />);
}

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

beforeEach(() => {
  hubDouble.reset();
  historyDouble.reset();
  writeRange('1h');
  onBack.mockClear();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    dataTime: now,
    systems: [
      testSystem({
        id: 'a',
        name: 'pve-main',
        uptimeSeconds: 42 * 86400,
        hostname: 'pve',
        kernel: '6.8.12-pve',
        usage: { cpuPercent: 47, memoryPercent: 72, diskPercent: 58 },
      }),
    ],
  });
});

const points = [testStatsPoint({ time: now - 60_000 }), testStatsPoint({ time: now })];

it('shows the system with its rings, charts and facts at once', async () => {
  historyDouble.set('a', '1h', { status: 'saved', stats: points, confirmedAt: now });
  await show();
  expect(screen.getByRole('header', { name: 'pve-main' })).toBeOnTheScreen();
  expect(screen.getByText('Up 42 days')).toBeOnTheScreen();
  expect(screen.getByLabelText('CPU 47%')).toBeOnTheScreen();
  expect(screen.getByLabelText('Memory now 4 of 8 GB')).toBeOnTheScreen();
  expect(screen.getByText('6.8.12-pve')).toBeOnTheScreen();
  expect(historyDouble.activeWatches()).toEqual([
    { systemId: 'a', range: '1h', active: true, stopped: false },
  ]);
});

it('shows loading, then no data in the range', async () => {
  await show();
  expect(screen.getAllByLabelText('Loading chart').length).toBeGreaterThan(0);
  await act(async () =>
    historyDouble.set('a', '1h', { status: 'ready', stats: [], confirmedAt: now }),
  );
  expect(screen.getByText('No data for this time range')).toBeOnTheScreen();
});

it('says when the hub refuses the charts', async () => {
  historyDouble.set('a', '1h', { status: 'failed', problem: 'forbidden' });
  await show();
  expect(screen.getByText("Can't load the charts")).toBeOnTheScreen();
});

it('marks saved data with its age while the hub cannot be reached', async () => {
  hubDouble.set({ connection: 'unreachable', dataTime: now - 14 * 60_000 });
  historyDouble.set('a', '1h', { status: 'saved', stats: points, confirmedAt: now - 14 * 60_000 });
  await show();
  expect(screen.getByText('Saved data from 14 min ago')).toBeOnTheScreen();
});

it('says a down system is down and leaves its rings empty', async () => {
  hubDouble.updateSystem('a', { status: 'down' });
  await show();
  expect(screen.getByText('Down')).toBeOnTheScreen();
  expect(screen.getByLabelText('CPU –')).toBeOnTheScreen();
  expect(screen.getByText(/lost contact/)).toBeOnTheScreen();
});

it('remembers the time range, and offers the 1 minute range only while the system is up', async () => {
  hubDouble.updateSystem('a', { status: 'paused' });
  await show();
  await fireEvent.press(screen.getByRole('tab', { name: 'last minute' }));
  expect(screen.getByText('The 1 minute range needs the system to be up')).toBeOnTheScreen();
  expect(historyDouble.activeWatches().at(-1)).toMatchObject({ range: '1m' });
  await screen.unmount();
  await show();
  expect(screen.getByRole('tab', { name: 'last minute', selected: true })).toBeOnTheScreen();
});

it('stops live data while another screen covers it', async () => {
  writeRange('1m');
  const view = await show();
  expect(historyDouble.activeWatches()).toHaveLength(1);
  await view.rerender(<SystemDetailScreen systemId="a" active={false} onBack={onBack} />);
  expect(historyDouble.activeWatches()).toHaveLength(0);
  await view.unmount();
  expect(historyDouble.watches.every((w) => w.stopped)).toBe(true);
});

it('says when the system was removed meanwhile', async () => {
  await show();
  await act(async () => hubDouble.set({ systems: [] }));
  expect(screen.getByText('This system is gone')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to systems' }));
  expect(onBack).toHaveBeenCalled();
});

it('points to a longer range when the 1 minute range cannot be live', async () => {
  writeRange('1m');
  hubDouble.set({ connection: 'polling' });
  await show();
  expect(
    screen.getByText('The 1 minute range needs a live connection to the hub'),
  ).toBeOnTheScreen();
  expect(screen.queryByLabelText('Loading chart')).toBeNull();
});

it('keeps the 1 minute range loading while the hub is still connecting', async () => {
  writeRange('1m');
  hubDouble.set({ connection: 'connecting' });
  await show();
  expect(screen.getAllByLabelText('Loading chart').length).toBeGreaterThan(0);
  expect(screen.queryByText('The 1 minute range needs a live connection to the hub')).toBeNull();
});

it('does not call a system gone before this session has loaded the hub', async () => {
  hubDouble.set({ connection: 'connecting', systems: [testSystem({ id: 'other' })] });
  await show();
  expect(screen.queryByText('This system is gone')).toBeNull();
  expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
  await act(async () => hubDouble.set({ connection: 'live' }));
  expect(screen.getByText('This system is gone')).toBeOnTheScreen();
});

describe('pausing', () => {
  it('asks only once when tapped twice', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await show();
    const button = screen.getByRole('button', { name: 'Pause monitoring of pve-main' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0]![2]!;
    await act(async () => buttons.find((b) => b.text === 'Cancel')!.onPress!());
    await fireEvent.press(button);
    expect(alert).toHaveBeenCalledTimes(2);
    alert.mockRestore();
  });

  it('asks before pausing, and shows a failure', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    hubDouble.answers.pauseSystem = { ok: false, problem: 'unreachable' };
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Pause monitoring of pve-main' }));
    expect(hubDouble.calls.some((c) => c.action === 'pauseSystem')).toBe(false);
    const buttons = alert.mock.calls[0]![2]!;
    await act(async () => buttons.find((b) => b.text === 'Pause')!.onPress!());
    expect(hubDouble.calls).toContainEqual({ action: 'pauseSystem', args: ['a'] });
    expect(
      screen.getByText("Couldn't pause this system. Check your connection and try again."),
    ).toBeOnTheScreen();
    alert.mockRestore();
  });

  it('resumes a paused system without asking', async () => {
    hubDouble.updateSystem('a', { status: 'paused' });
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Resume monitoring of pve-main' }));
    expect(hubDouble.calls).toContainEqual({ action: 'resumeSystem', args: ['a'] });
  });

  it('is hidden from readonly users', async () => {
    hubDouble.set({ hubs: [testSavedHub({ role: 'readonly' })] });
    await show();
    expect(screen.queryByRole('button', { name: /Pause monitoring/ })).toBeNull();
  });
});
