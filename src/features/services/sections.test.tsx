import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ServicesSection } from '@/features/services';
import { UpdatesSection } from '@/features/updates';
import { hubDouble, servicesDouble, testService, testSystem } from '@/hub/testing';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useIsFocused: () => true,
}));

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  hubDouble.reset();
  servicesDouble.reset();
});

it('shows nothing for a system that reports no services or updates', async () => {
  const system = testSystem({
    id: 's1',
    services: null,
    packageUpdates: { total: 0, security: 0 },
  });
  await render(
    <>
      <ServicesSection system={system} />
      <UpdatesSection system={system} />
    </>,
  );
  expect(screen.toJSON()).toBeNull();
  expect(servicesDouble.active()).toEqual({});
});

it('counts services and names the failed ones', async () => {
  servicesDouble.set('s1', {
    loaded: true,
    data: [
      testService({ name: 'nginx', systemId: 's1' }),
      testService({ name: 'backup-sync', systemId: 's1', state: 'failed', subState: 'failed' }),
    ],
  });
  await render(
    <ServicesSection system={testSystem({ id: 's1', services: { total: 9, failed: 1 } })} />,
  );
  expect(screen.getByText('9 systemd services')).toBeOnTheScreen();
  expect(screen.getByText('1 failed: backup-sync')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: /^Services/ }));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/services/[systemId]',
    params: { systemId: 's1' },
  });
});

it('loads no list when no service failed', async () => {
  await render(
    <ServicesSection system={testSystem({ id: 's1', services: { total: 4, failed: 0 } })} />,
  );
  expect(screen.getByText('None failed')).toBeOnTheScreen();
  expect(servicesDouble.active()).toEqual({});
});

it('counts pending updates and marks security ones', async () => {
  await render(
    <UpdatesSection system={testSystem({ id: 's1', packageUpdates: { total: 6, security: 3 } })} />,
  );
  expect(screen.getByText('6 pending updates')).toBeOnTheScreen();
  expect(screen.getByText('3 security')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: /^Package updates/ }));
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/updates/[systemId]',
    params: { systemId: 's1' },
  });
});
