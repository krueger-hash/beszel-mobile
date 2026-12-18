import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { setFormatLocale } from '@/components/format';
import {
  containersDouble,
  hubDouble,
  testContainer,
  testContainerInfo,
  testSavedHub,
  testSystem,
} from '@/hub/testing';

import { ContainerDetail } from './container-detail';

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

const postgres = testContainer({
  id: '08a7cfc209a7',
  name: 'postgres',
  systemId: 's1',
  image: 'postgres:16.6',
  ports: '5432',
  health: 'unhealthy',
  status: 'Up 13 days (unhealthy)',
});

beforeEach(() => {
  hubDouble.reset();
  containersDouble.reset();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    systems: [testSystem({ id: 's1', name: 'pve-main' })],
  });
  containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [postgres] });
});

const actions = () => containersDouble.calls.map((c) => c.action);

it('shows status, health, image, system and ports, and keeps the container live', async () => {
  const view = await render(<ContainerDetail id={postgres.id} />);
  expect(containersDouble.liveCount()).toBe(1);
  expect(screen.getByRole('header', { name: 'postgres' })).toBeOnTheScreen();
  expect(screen.getByText('Unhealthy · Up 13 days')).toBeOnTheScreen();
  expect(screen.getByText('postgres:16.6')).toBeOnTheScreen();
  expect(screen.getByText('5432')).toBeOnTheScreen();
  expect(screen.getByRole('link', { name: 'System: pve-main' })).toBeOnTheScreen();
  await view.unmount();
  expect(containersDouble.liveCount()).toBe(0);
});

it('loads charts for the chosen time range', async () => {
  const now = Date.now();
  containersDouble.answers.loadHistory = {
    ok: true,
    data: {
      times: [now - 120_000, now - 60_000],
      cpuPercent: [12, 47],
      memoryBytes: [1024, 2048],
      sentBytesPerSecond: [1, 2],
      receivedBytesPerSecond: [3, 4],
      loadedAt: now,
    },
  };
  await render(<ContainerDetail id={postgres.id} />);
  expect(containersDouble.calls[0]).toEqual({
    action: 'loadHistory',
    args: [{ id: postgres.id, systemId: 's1', name: 'postgres' }, '1h'],
  });
  expect(
    screen.getByRole('image', { name: /^CPU, last hour\. lowest 12%, highest 47%/ }),
  ).toBeOnTheScreen();

  // A failed reload a minute later keeps the charts and says how old they are.
  containersDouble.answers.loadHistory = { ok: false, problem: 'unreachable' };
  await act(async () => containersDouble.update(postgres.id, { updatedAt: now + 60_000 }));
  expect(
    screen.getByRole('image', { name: /^CPU, last hour\. lowest 12%, highest 47%/ }),
  ).toBeOnTheScreen();
  expect(screen.getByText(/^Couldn't update the charts\. They show data from/)).toBeOnTheScreen();

  // Another range shows loading, not the last hour's charts.
  const pending = jest
    .spyOn(containersDouble.api, 'loadHistory')
    .mockReturnValue(new Promise(() => {}));
  await fireEvent.press(screen.getByRole('tab', { name: 'last week' }));
  expect(pending).toHaveBeenLastCalledWith(expect.anything(), '1w');
  expect(screen.getAllByLabelText('Loading chart').length).toBeGreaterThan(0);
  expect(screen.queryByRole('image', { name: /^CPU/ })).toBeNull();
  pending.mockRestore();
});

it('shows info with environment values hidden until tapped', async () => {
  containersDouble.answers.fetchInfo = {
    ok: true,
    data: testContainerInfo({
      restartPolicy: 'unless-stopped',
      environment: [{ name: 'POSTGRES_PASSWORD', value: 'hunter2' }],
    }),
  };
  await render(<ContainerDetail id={postgres.id} />);
  expect(actions()).not.toContain('fetchInfo');
  await fireEvent.press(screen.getByRole('tab', { name: 'Container info' }));
  expect(actions()).toContain('fetchInfo');
  expect(screen.getByText('unless-stopped')).toBeOnTheScreen();
  expect(screen.queryByText('hunter2')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'POSTGRES_PASSWORD: Hidden' }));
  expect(screen.getByText('hunter2')).toBeOnTheScreen();
});

it('hides labels and the command until tapped too', async () => {
  containersDouble.answers.fetchInfo = {
    ok: true,
    data: testContainerInfo({
      command: 'server --token=s3cret',
      labels: [{ name: 'traefik.auth', value: 'user:hash' }],
    }),
  };
  await render(<ContainerDetail id={postgres.id} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Container info' }));
  expect(screen.queryByText('server --token=s3cret')).toBeNull();
  expect(screen.queryByText('user:hash')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Command: Hidden' }));
  await fireEvent.press(screen.getByRole('button', { name: 'traefik.auth: Hidden' }));
  expect(screen.getByText('server --token=s3cret')).toBeOnTheScreen();
  expect(screen.getByText('user:hash')).toBeOnTheScreen();
});

it('shows logs as text and refreshes them', async () => {
  containersDouble.answers.fetchLogs = {
    ok: true,
    data: { text: 'first line\nsecond line\n', olderOmitted: false },
  };
  await render(<ContainerDetail id={postgres.id} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Logs' }));
  expect(screen.getByText('first line\nsecond line')).toBeOnTheScreen();
  expect(screen.getByText('2 lines')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Jump to end' })).toBeOnTheScreen();

  containersDouble.answers.fetchLogs = {
    ok: true,
    data: { text: 'third line', olderOmitted: false },
  };
  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));
  expect(screen.getByText('third line')).toBeOnTheScreen();
  expect(actions().filter((a) => a === 'fetchLogs')).toHaveLength(2);

  // A failed refresh keeps the lines and says so.
  containersDouble.answers.fetchLogs = { ok: false, problem: 'agentFailed' };
  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));
  expect(screen.getByText('third line')).toBeOnTheScreen();
  expect(screen.getByText(/^Couldn't refresh: The agent didn't answer/)).toBeOnTheScreen();
});

it('says when older log output was left out', async () => {
  containersDouble.answers.fetchLogs = { ok: true, data: { text: 'tail', olderOmitted: true } };
  await render(<ContainerDetail id={postgres.id} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Logs' }));
  expect(screen.getByText(/^Older output was left out/)).toBeOnTheScreen();
});

it('explains a hub with container details turned off', async () => {
  containersDouble.answers.fetchLogs = { ok: false, problem: 'detailsUnavailable' };
  containersDouble.answers.fetchInfo = { ok: false, problem: 'detailsUnavailable' };
  await render(<ContainerDetail id={postgres.id} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Logs' }));
  expect(screen.getByText('Container details are not available')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab', { name: 'Container info' }));
  expect(screen.getByText('Container details are not available')).toBeOnTheScreen();
});

it('offers to try again when the agent does not answer', async () => {
  containersDouble.answers.fetchLogs = { ok: false, problem: 'agentFailed' };
  await render(<ContainerDetail id={postgres.id} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Logs' }));
  expect(screen.getByText("The agent didn't answer")).toBeOnTheScreen();
  containersDouble.answers.fetchLogs = {
    ok: true,
    data: { text: 'back again', olderOmitted: false },
  };
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('back again')).toBeOnTheScreen();
});

it('stays live only while focused', async () => {
  const router = jest.requireMock<{ useIsFocused: () => boolean }>('expo-router');
  const focused = jest.spyOn(router, 'useIsFocused').mockReturnValue(false);
  await render(<ContainerDetail id={postgres.id} />);
  expect(containersDouble.liveCount()).toBe(0);
  focused.mockRestore();
});

it('keeps showing a container that went away, marked as gone', async () => {
  await render(<ContainerDetail id={postgres.id} />);
  await act(async () => containersDouble.remove(postgres.id));
  expect(screen.getByText(/no longer reported/)).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: 'postgres' })).toBeOnTheScreen();
});

it('says when the container is unknown', async () => {
  await render(<ContainerDetail id="ffffffffffff" />);
  expect(screen.getByText('Container gone')).toBeOnTheScreen();
});

it('waits for containers to load before deciding', async () => {
  containersDouble.set({ loaded: false, dataTime: null, containers: [] });
  hubDouble.set({ connection: 'connecting' });
  await render(<ContainerDetail id={postgres.id} />);
  expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
});
