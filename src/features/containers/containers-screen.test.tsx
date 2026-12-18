import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { setFormatLocale } from '@/components/format';
import {
  containersDouble,
  hubDouble,
  testContainer,
  testSavedHub,
  testSystem,
} from '@/hub/testing';

import { ContainersScreen } from './containers-screen';
import { resetViewOptions } from './view-options';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
// FlashList ships ES modules that the test preset does not compile; FlatList takes the same props.
jest.mock('@shopify/flash-list', () => ({
  FlashList: jest.requireActual('react-native').FlatList,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useIsFocused: jest.fn(() => true),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const { router, useIsFocused } = jest.requireMock<{
  router: { push: jest.Mock };
  useIsFocused: jest.Mock;
}>('expo-router');

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

beforeEach(() => {
  useIsFocused.mockReturnValue(true);
  hubDouble.reset();
  containersDouble.reset();
  resetViewOptions();
  router.push.mockClear();
});

function liveHub() {
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    systems: [
      testSystem({ id: 's1', name: 'pve-main' }),
      testSystem({ id: 's2', name: 'pi-garage', status: 'down' }),
    ],
  });
}

const web = testContainer({ id: 'web', name: 'web', systemId: 's1', image: 'nginx:1.27' });
const sick = testContainer({
  id: 'sick',
  name: 'zz-app',
  systemId: 's1',
  health: 'unhealthy',
  status: 'Up 2 hours (unhealthy)',
  image: 'ghcr.io/acme/app',
});
const pi = testContainer({ id: 'pi', name: 'mqtt', systemId: 's2', image: 'eclipse-mosquitto' });

it('keeps containers live while shown and lists them, unhealthy first, in words', async () => {
  liveHub();
  containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [web, sick, pi] });
  const view = await render(<ContainersScreen />);
  expect(containersDouble.liveCount()).toBe(1);

  expect(screen.getByText('3 containers on 2 systems, 1 unhealthy')).toBeOnTheScreen();
  const rows = screen.getAllByRole('button', { name: /on (pve-main|pi-garage)/ });
  expect(rows[0]).toHaveProp('accessibilityLabel', expect.stringMatching(/^zz-app, Unhealthy/));
  expect(screen.getByText('Unhealthy · Up 2 hours')).toBeOnTheScreen();
  expect(screen.getByText('pi-garage is down')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: /^web,/ }));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/container/[id]', params: { id: 'web' } });

  await view.unmount();
  expect(containersDouble.liveCount()).toBe(0);
});

it('stops loading while another tab is shown', async () => {
  liveHub();
  containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [web] });
  const view = await render(<ContainersScreen />);
  expect(containersDouble.liveCount()).toBe(1);
  // Tabs stay mounted after a visit; only focus says whether the list is on screen.
  useIsFocused.mockReturnValue(false);
  await view.rerender(<ContainersScreen />);
  expect(containersDouble.liveCount()).toBe(0);
  useIsFocused.mockReturnValue(true);
  await view.rerender(<ContainersScreen />);
  expect(containersDouble.liveCount()).toBe(1);
});

it('searches by name, image and system, and says when nothing matches', async () => {
  liveHub();
  containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [web, sick, pi] });
  await render(<ContainersScreen />);
  const search = screen.getByLabelText('Search name, image or system');

  await fireEvent.changeText(search, 'garage');
  expect(screen.getByRole('button', { name: /^mqtt,/ })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^web,/ })).toBeNull();

  await fireEvent.changeText(search, 'nothing-like-this');
  expect(screen.getByText('No matches')).toBeOnTheScreen();
  // The search field has its own clear button; this is the one under the message.
  await fireEvent.press(screen.getAllByRole('button', { name: 'Clear search' }).at(-1)!);
  expect(screen.getByRole('button', { name: /^web,/ })).toBeOnTheScreen();
});

it('groups by system, and offers stacks only when the hub sends them', async () => {
  liveHub();
  containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [web, pi] });
  await render(<ContainersScreen />);
  expect(screen.queryByRole('tab', { name: 'Group by stack' })).toBeNull();

  await fireEvent.press(screen.getByRole('tab', { name: 'Group by system' }));
  expect(screen.getByRole('header', { name: /pve-main/ })).toBeOnTheScreen();

  await act(async () => containersDouble.update('web', { stack: 'proxy' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'Group by stack' }));
  expect(screen.getByText('proxy')).toBeOnTheScreen();
  expect(screen.getByText('No stack')).toBeOnTheScreen();

  const search = screen.getByLabelText('Search name, image, system or stack');
  await fireEvent.changeText(search, 'proxy');
  expect(screen.getByRole('button', { name: /^web,/ })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^mqtt,/ })).toBeNull();
});

it('shows a live change in the changed row', async () => {
  liveHub();
  containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [web, pi] });
  await render(<ContainersScreen />);
  await act(async () => containersDouble.update('web', { health: 'unhealthy' }));
  expect(screen.getByRole('button', { name: /^web, Unhealthy/ })).toBeOnTheScreen();
});

describe('states', () => {
  it('shows placeholders while loading', async () => {
    hubDouble.set({ hubs: [testSavedHub()], connection: 'connecting' });
    await render(<ContainersScreen />);
    expect(screen.getByLabelText('Loading containers')).toBeOnTheScreen();
  });

  it('says when the hub has no containers', async () => {
    liveHub();
    containersDouble.set({ loaded: true, dataTime: Date.now(), containers: [] });
    await render(<ContainersScreen />);
    expect(screen.getByText('No containers')).toBeOnTheScreen();
  });

  it('shows saved data with its age while the hub cannot be reached', async () => {
    hubDouble.set({
      hubs: [testSavedHub()],
      connection: 'unreachable',
      systems: [testSystem({ id: 's1' })],
    });
    containersDouble.set({ loaded: false, dataTime: Date.now() - 14 * 60_000, containers: [web] });
    await render(<ContainersScreen />);
    expect(screen.getByText('Saved data from 14 min ago')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^web,.*saved data, not live/ })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(hubDouble.calls.map((c) => c.action)).toContain('refresh');
    expect(containersDouble.calls.map((c) => c.action)).toContain('refresh');
  });

  it('says when saved data holds only part of a big hub', async () => {
    hubDouble.set({ hubs: [testSavedHub()], connection: 'unreachable' });
    containersDouble.set({
      loaded: false,
      dataTime: Date.now(),
      containers: [web],
      savedTotal: 2400,
    });
    await render(<ContainersScreen />);
    expect(screen.getByText(/^Saved data keeps 1 of 2400 containers/)).toBeOnTheScreen();
  });

  it('says when the hub cannot be reached and nothing is saved', async () => {
    hubDouble.set({ hubs: [testSavedHub()], connection: 'unreachable' });
    await render(<ContainersScreen />);
    expect(screen.getByText("Can't reach this hub")).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });

  it('asks for a hub when there is none', async () => {
    await render(<ContainersScreen />);
    expect(screen.getByText('No hub yet')).toBeOnTheScreen();
  });
});
