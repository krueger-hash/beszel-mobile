import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import {
  alertsDouble,
  hubDouble,
  testAlert,
  testHistoryEntry,
  testQuietHours,
  testSavedHub,
  testSystem,
} from '@/hub/testing';

import { AlertsScreen } from './alerts-screen';
import { withSafeArea } from './test-utils';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
// FlashList ships ES modules Jest does not load; FlatList takes the same props used here.
jest.mock('@shopify/flash-list', () => ({
  FlashList: jest.requireActual('react-native').FlatList,
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));

const show = () => render(withSafeArea(<AlertsScreen />));

const NOW = Date.UTC(2026, 11, 17, 10, 0);
const MIN = 60_000;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  hubDouble.reset();
  alertsDouble.reset();
  jest.mocked(router.push).mockClear();
});

afterEach(() => jest.useRealTimers());

function liveHub(overrides: Partial<Parameters<typeof hubDouble.set>[0]> = {}) {
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    dataTime: NOW,
    systems: [
      testSystem({ id: 'pi', name: 'pi-garage', status: 'down' }),
      testSystem({ id: 'nas', name: 'nas-01', usage: { diskPercent: 91 } }),
      testSystem({ id: 'db', name: 'db-primary' }),
    ],
    ...overrides,
  });
}

it('shows loading while the first data arrives', async () => {
  hubDouble.set({ hubs: [testSavedHub()], connection: 'connecting', dataTime: null });
  await show();
  expect(screen.getByLabelText('Loading alerts')).toBeTruthy();
});

it('says the hub is unreachable when there is nothing saved, and retries', async () => {
  hubDouble.set({ hubs: [testSavedHub()], connection: 'unreachable', dataTime: null });
  await show();
  expect(screen.getByText("Can't reach this hub")).toBeTruthy();
  await fireEvent.press(screen.getByText('Try again'));
  expect(hubDouble.calls.map((c) => c.action)).toContain('refresh');
});

it('invites to add an alert when none is set up, and says there is no history', async () => {
  liveHub();
  alertsDouble.set({ historyLoaded: true, quietHoursLoaded: true });
  await show();
  expect(screen.getByText('No alerts set up')).toBeTruthy();
  expect(screen.getByText('No resolved alerts yet')).toBeTruthy();
  await fireEvent.press(screen.getByText('Add alert'));
  expect(router.push).toHaveBeenCalledWith('/alerts/edit');
});

it('says nothing is active when alerts exist but none is', async () => {
  liveHub();
  alertsDouble.set({ alerts: [testAlert({ systemId: 'db' })], historyLoaded: true });
  await show();
  expect(screen.getByText('No active alerts')).toBeTruthy();
});

it('shows active alerts in words, down first, and opens their system', async () => {
  liveHub();
  const status = testAlert({ id: 's', systemId: 'pi', kind: 'Status', threshold: 0, active: true });
  const disk = testAlert({ id: 'd', systemId: 'nas', kind: 'Disk', threshold: 90, active: true });
  alertsDouble.set({
    alerts: [disk, status],
    historyLoaded: true,
    history: [
      testHistoryEntry({
        alertId: 'd',
        systemId: 'nas',
        kind: 'Disk',
        startedAt: NOW - 10 * MIN,
        resolvedAt: null,
      }),
      testHistoryEntry({
        alertId: 's',
        systemId: 'pi',
        kind: 'Status',
        startedAt: NOW - 12 * MIN,
        resolvedAt: null,
      }),
    ],
  });
  await show();

  const cards = screen.getAllByLabelText(/^(Down|Needs attention),/);
  expect(cards.map((c) => c.props.accessibilityLabel)).toEqual([
    expect.stringMatching(/^Down, pi-garage, Connection lost, Down for 12 min, since /),
    expect.stringMatching(/^Needs attention, nas-01, Disk at 91%, Above 90% for 10 min, since /),
  ]);
  await fireEvent.press(screen.getByText('Connection lost'));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/system/[id]',
    params: { id: 'pi' },
  });
});

it('lists resolved alerts by time and opens their system', async () => {
  liveHub();
  alertsDouble.set({
    alerts: [testAlert({ systemId: 'db' })],
    historyLoaded: true,
    history: [
      testHistoryEntry({
        systemId: 'db',
        kind: 'CPU',
        value: 80,
        startedAt: NOW - 3 * MIN,
        resolvedAt: NOW - MIN,
      }),
      testHistoryEntry({
        systemId: 'gone',
        systemName: 'old-box',
        kind: 'Status',
        startedAt: NOW - 60 * MIN,
        resolvedAt: NOW - 58 * MIN,
      }),
    ],
  });
  await show();
  expect(screen.getByText('CPU above 80%')).toBeTruthy();
  expect(screen.getByText('db-primary. Resolved after 2 min')).toBeTruthy();
  expect(screen.getByText('old-box. Resolved after 2 min')).toBeTruthy();
  await fireEvent.press(screen.getByText('CPU above 80%'));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/system/[id]',
    params: { id: 'db' },
  });
});

it('shows saved data with its age while the hub is unreachable', async () => {
  liveHub({ connection: 'unreachable', dataTime: NOW - 5 * MIN });
  alertsDouble.set({ historyLoaded: true });
  await show();
  expect(screen.getByText('Saved data from 5 min ago')).toBeTruthy();
  expect(screen.getByText("Can't reach this hub.")).toBeTruthy();
});

it('offers to try again when older entries failed to load', async () => {
  liveHub();
  alertsDouble.set({
    historyLoaded: true,
    hasMoreHistory: true,
    olderFailed: true,
    history: [testHistoryEntry({ systemId: 'db' })],
  });
  await show();
  expect(screen.getByText("Couldn't load older alerts.")).toBeTruthy();
  await fireEvent.press(screen.getByText('Try again'));
  expect(alertsDouble.calls.map((c) => c.action)).toContain('loadOlderHistory');
});

it('ends with quiet hours once all history is shown, saying which is quiet now', async () => {
  liveHub();
  alertsDouble.set({
    historyLoaded: true,
    quietHoursLoaded: true,
    quietHours: [
      // 00:00 to 23:59 UTC: quiet now in any time zone's view of the hub.
      testQuietHours({ start: Date.UTC(2026, 11, 1, 0, 0), end: Date.UTC(2026, 11, 1, 23, 59) }),
      testQuietHours({
        id: 'once',
        systemId: 'nas',
        repeat: 'once',
        start: NOW - 120 * MIN,
        end: NOW - 60 * MIN,
      }),
    ],
  });
  await show();
  expect(screen.getByRole('header', { name: 'Quiet hours' })).toBeTruthy();
  expect(screen.getByText('All systems. Quiet now')).toBeTruthy();
  expect(screen.getByText('nas-01. Over')).toBeTruthy();
});
