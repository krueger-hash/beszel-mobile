import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { setFormatLocale } from '@/components/format';
import { hubDouble, servicesDouble, testSavedHub, testService, testSystem } from '@/hub/testing';

import { ServicesScreen } from './services-screen';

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

const nginx = testService({ name: 'nginx', systemId: 's1', cpuPercent: 1.83 });
const backup = testService({
  name: 'backup-sync',
  systemId: 's1',
  state: 'failed',
  subState: 'failed',
  cpuPercent: null,
  memoryBytes: null,
});

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  hubDouble.reset();
  servicesDouble.reset();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    systems: [testSystem({ id: 's1', name: 'web-fra-1', services: { total: 2, failed: 1 } })],
  });
});

it('lists failed services first with their state in words, while the screen is shown', async () => {
  servicesDouble.set('s1', { loaded: true, dataTime: Date.now(), data: [nginx, backup] });
  const view = await render(<ServicesScreen systemId="s1" />);
  expect(servicesDouble.active()).toEqual({ s1: 1 });
  expect(screen.getByText('web-fra-1')).toBeOnTheScreen();
  expect(screen.getByText('2 systemd services · 1 failed')).toBeOnTheScreen();
  const rows = screen.getAllByRole('button', { name: /^(nginx|backup-sync),/ });
  expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
    'backup-sync, Failed',
    'nginx, Active, running. CPU 1.83%, memory 50 MB',
  ]);

  await fireEvent.press(rows[0]!);
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/services/[systemId]/[name]',
    params: { systemId: 's1', name: 'backup-sync' },
  });
  await view.unmount();
  expect(servicesDouble.active()).toEqual({});
});

it('searches, and offers to clear a search without matches', async () => {
  servicesDouble.set('s1', { loaded: true, dataTime: Date.now(), data: [nginx, backup] });
  await render(<ServicesScreen systemId="s1" />);
  await fireEvent.changeText(screen.getByLabelText('Search name or state'), 'zzz');
  expect(screen.getByText('No service matches “zzz”.')).toBeOnTheScreen();
  // The search field has its own clear button; this is the one under the message.
  await fireEvent.press(screen.getAllByRole('button', { name: 'Clear search' }).at(-1)!);
  expect(screen.getAllByRole('button', { name: /^(nginx|backup-sync),/ })).toHaveLength(2);
});

it('shows loading, then an error with a way to try again', async () => {
  servicesDouble.set('s1', { loading: true });
  await render(<ServicesScreen systemId="s1" />);
  expect(screen.getByLabelText('Loading services')).toBeOnTheScreen();

  await act(() => servicesDouble.set('s1', { loading: false, problem: 'unreachable' }));
  expect(await screen.findByText("Can't reach this hub")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(servicesDouble.reloads).toEqual(['s1']);
});

it('says when a system reports no services', async () => {
  servicesDouble.set('s1', { loaded: true, dataTime: Date.now(), data: [] });
  await render(<ServicesScreen systemId="s1" />);
  expect(screen.getByText('No services')).toBeOnTheScreen();
});

it('marks saved data with its age while the hub cannot be reached', async () => {
  hubDouble.set({ connection: 'unreachable' });
  servicesDouble.set('s1', {
    loaded: false,
    dataTime: Date.now() - 5 * 60_000,
    data: [nginx],
    problem: 'unreachable',
  });
  await render(<ServicesScreen systemId="s1" />);
  expect(screen.getByText('Saved data from 5 min ago')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /^nginx,/ })).toBeOnTheScreen();
});
