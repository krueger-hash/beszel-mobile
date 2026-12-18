import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { setFormatLocale } from '@/components/format';
import {
  hubDouble,
  servicesDouble,
  testSavedHub,
  testService,
  testServiceDetails,
  testSystem,
} from '@/hub/testing';

import { ServiceDetail } from './service-detail';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useIsFocused: () => true,
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

const backup = testService({
  name: 'backup-sync',
  systemId: 's1',
  state: 'failed',
  subState: 'failed',
});

beforeEach(() => {
  hubDouble.reset();
  servicesDouble.reset();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    systems: [testSystem({ id: 's1', name: 'web-fra-1', services: { total: 1, failed: 1 } })],
  });
  servicesDouble.set('s1', { loaded: true, dataTime: Date.now(), data: [backup] });
});

const actions = () => servicesDouble.calls.map((c) => c.action);

it('shows what systemd says about the service, and loads logs only when asked', async () => {
  servicesDouble.answers.fetchDetails = {
    ok: true,
    data: testServiceDetails({
      description: 'Nightly offsite backup sync',
      activeState: 'failed',
      subState: 'failed',
      result: 'exit-code',
      memoryLimitBytes: 'unlimited',
      restarts: 5,
      triggeredBy: ['backup-sync.timer'],
    }),
  };
  await render(<ServiceDetail systemId="s1" name="backup-sync" />);
  expect(screen.getByRole('header', { name: 'backup-sync' })).toBeOnTheScreen();
  expect(screen.getByText('Last reported: Failed')).toBeOnTheScreen();
  expect(await screen.findByText('Nightly offsite backup sync')).toBeOnTheScreen();
  expect(screen.getByText('failed (failed)')).toBeOnTheScreen();
  expect(screen.getByText('exit-code')).toBeOnTheScreen();
  expect(screen.getByText('Unlimited')).toBeOnTheScreen();
  expect(screen.getByText('backup-sync.timer')).toBeOnTheScreen();
  expect(actions()).toEqual(['fetchDetails']);
  expect(servicesDouble.calls[0]!.args).toEqual([{ systemId: 's1', name: 'backup-sync' }]);

  servicesDouble.answers.fetchLogs = {
    ok: true,
    data: { available: true, text: 'line one\nrsync error', olderOmitted: true },
  };
  await fireEvent.press(screen.getByRole('tab', { name: 'Logs' }));
  expect(await screen.findByText('line one\nrsync error')).toBeOnTheScreen();
  expect(screen.getByText('2 lines')).toBeOnTheScreen();
  expect(screen.getByText(/Older output was left out/)).toBeOnTheScreen();
  expect(actions()).toEqual(['fetchDetails', 'fetchLogs']);
});

it('says clearly when the agent cannot read the journal', async () => {
  servicesDouble.answers.fetchLogs = { ok: true, data: { available: false } };
  await render(<ServiceDetail systemId="s1" name="backup-sync" />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Logs' }));
  expect(await screen.findByText('Logs are not available')).toBeOnTheScreen();
});

it('says when the hub does not answer for details, and offers a retry when the agent fails', async () => {
  servicesDouble.answers.fetchDetails = { ok: false, problem: 'detailsUnavailable' };
  const view = await render(<ServiceDetail systemId="s1" name="backup-sync" />);
  expect(await screen.findByText(/does not answer requests for service details/)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  await view.unmount();

  servicesDouble.answers.fetchDetails = { ok: false, problem: 'agentFailed' };
  await render(<ServiceDetail systemId="s1" name="backup-sync" />);
  expect(await screen.findByText("The agent didn't answer")).toBeOnTheScreen();
  servicesDouble.answers.fetchDetails = { ok: true, data: testServiceDetails() };
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('A test service')).toBeOnTheScreen();
});

it('marks a service that is no longer reported', async () => {
  await render(<ServiceDetail systemId="s1" name="old-service" />);
  expect(screen.getByText(/no longer reported/)).toBeOnTheScreen();
});

it('never shows the previous hub’s answer after a hub switch', async () => {
  hubDouble.set({ hubs: [testSavedHub(), testSavedHub({ id: 'hub2', label: 'other' })] });
  servicesDouble.answers.fetchDetails = {
    ok: true,
    data: testServiceDetails({ description: 'From the first hub' }),
  };
  await render(<ServiceDetail systemId="s1" name="backup-sync" />);
  expect(await screen.findByText('From the first hub')).toBeOnTheScreen();

  servicesDouble.answers.fetchDetails = {
    ok: true,
    data: testServiceDetails({ description: 'From the second hub' }),
  };
  await act(() => hubDouble.set({ activeHubId: 'hub2' }));
  expect(screen.queryByText('From the first hub')).toBeNull();
  expect(await screen.findByText('From the second hub')).toBeOnTheScreen();
  expect(actions()).toEqual(['fetchDetails', 'fetchDetails']);
});
