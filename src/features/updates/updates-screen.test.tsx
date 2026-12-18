import { fireEvent, render, screen } from '@testing-library/react-native';

import { setFormatLocale } from '@/components/format';
import {
  hubDouble,
  testPackageUpdate,
  testPackageUpdates,
  testSavedHub,
  testSystem,
  updatesDouble,
} from '@/hub/testing';

import { UpdatesScreen } from './updates-screen';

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

beforeEach(() => {
  hubDouble.reset();
  updatesDouble.reset();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    systems: [
      testSystem({ id: 's1', name: 'web-fra-1', packageUpdates: { total: 2, security: 1 } }),
    ],
  });
});

it('lists updates with installed and new versions, security ones first and marked', async () => {
  updatesDouble.set('s1', {
    loaded: true,
    dataTime: Date.now(),
    data: testPackageUpdates({
      checkedAt: Date.now() - 2 * 60_000,
      packages: [
        testPackageUpdate({
          name: 'vim',
          currentVersion: '2:9.0.1378-2',
          newVersion: '2:9.0.1378-3',
        }),
        testPackageUpdate({
          name: 'nginx',
          currentVersion: '1.22.1-9',
          newVersion: '1.22.1-9+deb12u1',
          security: true,
        }),
      ],
    }),
  });
  await render(<UpdatesScreen systemId="s1" />);
  expect(updatesDouble.active()).toEqual({ s1: 1 });
  expect(
    screen.getByText('apt · 2 pending updates · 1 security · Checked 2 min ago'),
  ).toBeOnTheScreen();
  const rows = screen.getAllByLabelText(/, from /);
  expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
    'nginx, security, revision update, from 1.22.1-9 to 1.22.1-9+deb12u1',
    'vim, revision update, from 2:9.0.1378-2 to 2:9.0.1378-3',
  ]);
  expect(screen.getByText('Security')).toBeOnTheScreen();
  expect(screen.getByText('1.22.1-9+deb12u1')).toBeOnTheScreen();

  await fireEvent.changeText(screen.getByLabelText('Search package or version'), 'vim');
  expect(screen.getAllByLabelText(/, from /)).toHaveLength(1);
});

it('says when the package manager does not mark security updates', async () => {
  hubDouble.updateSystem('s1', { packageUpdates: { total: 1, security: null } });
  updatesDouble.set('s1', {
    loaded: true,
    data: testPackageUpdates({ securityKnown: false, manager: 'pacman' }),
  });
  await render(<UpdatesScreen systemId="s1" />);
  expect(screen.getByText(/does not mark security updates/)).toBeOnTheScreen();
});

it('explains a security count whose packages the package manager does not mark', async () => {
  hubDouble.updateSystem('s1', { packageUpdates: { total: 2, security: 1 } });
  updatesDouble.set('s1', {
    loaded: true,
    data: testPackageUpdates({
      manager: 'zypper',
      checkedAt: null,
      securityKnown: false,
      packages: [testPackageUpdate({ name: 'curl' }), testPackageUpdate({ name: 'zsh' })],
    }),
  });
  await render(<UpdatesScreen systemId="s1" />);
  expect(screen.getByText('zypper · 2 pending updates · 1 security')).toBeOnTheScreen();
  expect(screen.getByText(/does not say which packages/)).toBeOnTheScreen();
  expect(screen.queryByText('Security')).toBeNull();
});

it('says when the system is up to date', async () => {
  updatesDouble.set('s1', { loaded: true, data: testPackageUpdates({ packages: [] }) });
  await render(<UpdatesScreen systemId="s1" />);
  expect(screen.getByText('Up to date')).toBeOnTheScreen();
});

it('shows an error with a way to try again', async () => {
  updatesDouble.set('s1', { problem: 'agentFailed' });
  await render(<UpdatesScreen systemId="s1" />);
  expect(screen.getByText("The agent didn't answer")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(updatesDouble.reloads).toEqual(['s1']);
});
