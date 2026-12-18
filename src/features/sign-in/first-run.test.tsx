import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import RootLayout from '@/app/_layout';
import SignInRoute from '@/app/sign-in';
import { hubDouble, testSavedHub } from '@/hub/testing';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const routes = {
  _layout: RootLayout,
  '(tabs)/index': () => <Text>Systems tab</Text>,
  'sign-in': () => <Text>Add a hub screen</Text>,
};

beforeEach(() => hubDouble.reset());
afterEach(() => jest.restoreAllMocks());

describe('first run', () => {
  it('starts the hub and leads to adding a hub when none is saved', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    expect(await screen.findByText('Add a hub screen')).toBeOnTheScreen();
    expect(hubDouble.calls).toContainEqual({ action: 'start', args: [] });
  });

  it('opens the systems tab when a hub is saved', async () => {
    hubDouble.set({ hubs: [testSavedHub()] });
    await renderRouter(routes, { initialUrl: '/' });
    expect(await screen.findByText('Systems tab')).toBeOnTheScreen();
  });

  it('leaves the systems tab when the last hub is removed', async () => {
    hubDouble.set({ hubs: [testSavedHub()] });
    await renderRouter(routes, { initialUrl: '/' });
    await screen.findByText('Systems tab');
    await act(async () => hubDouble.hub.removeHub('hub1'));
    expect(await screen.findByText('Add a hub screen')).toBeOnTheScreen();
  });

  it('lands on Systems after the first sign-in', async () => {
    // As the real hub does: a successful sign-in saves the hub before it answers.
    jest.spyOn(hubDouble.hub, 'signIn').mockImplementation(async () => {
      const saved = testSavedHub();
      hubDouble.set({ hubs: [saved] });
      return { status: 'signedIn', hub: saved };
    });
    await renderRouter({ ...routes, 'sign-in': SignInRoute }, { initialUrl: '/' });
    await fireEvent.changeText(await screen.findByLabelText('Hub address'), 'beszel.example.com');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await fireEvent.changeText(screen.getByLabelText('Email'), 'me@example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Systems tab')).toBeOnTheScreen();
  });
});
