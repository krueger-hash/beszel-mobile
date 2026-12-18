import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import { hubDouble, testSavedHub } from '@/hub/testing';

import { SettingsScreen } from './settings-screen';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const home = testSavedHub({ id: 'home', label: 'homelab.example.com', version: '0.21.2' });
const office = testSavedHub({
  id: 'office',
  label: '10.0.0.5:8090',
  url: 'http://10.0.0.5:8090',
  insecure: true,
  signInRequired: true,
  version: null,
});

const actions = () => ({ addHub: jest.fn(), signInAgain: jest.fn() });

beforeEach(() => {
  hubDouble.reset();
  hubDouble.set({ hubs: [home, office], activeHubId: 'home' });
});

afterEach(() => jest.restoreAllMocks());

describe('SettingsScreen', () => {
  it('lists saved hubs with version, http note and sign-in state', async () => {
    await render(<SettingsScreen {...actions()} />);
    expect(screen.getByText('homelab.example.com')).toBeOnTheScreen();
    expect(screen.getByText('Beszel 0.21.2')).toBeOnTheScreen();
    expect(screen.getByText('In use')).toBeOnTheScreen();
    expect(screen.getByText('http: not encrypted')).toBeOnTheScreen();
    expect(screen.getByText('Sign-in expired')).toBeOnTheScreen();
    expect(screen.getByText('Beszel version unknown')).toBeOnTheScreen();
    expect(screen.getByText('App version')).toBeOnTheScreen();
  });

  it('switches to another hub', async () => {
    await render(<SettingsScreen {...actions()} />);
    expect(screen.queryByRole('button', { name: 'Use homelab.example.com' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Use 10.0.0.5:8090' }));
    expect(hubDouble.calls).toContainEqual({ action: 'switchHub', args: ['office'] });
  });

  it('adds a hub and signs in again', async () => {
    const a = actions();
    await render(<SettingsScreen {...a} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Add a hub' }));
    expect(a.addHub).toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Sign in again to homelab.example.com' }),
    ).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in again to 10.0.0.5:8090' }));
    expect(a.signInAgain).toHaveBeenCalledWith('office');
  });

  it('removes a hub only after confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<SettingsScreen {...actions()} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove 10.0.0.5:8090' }));
    expect(alert).toHaveBeenCalledWith(
      'Remove 10.0.0.5:8090?',
      expect.any(String),
      expect.any(Array),
    );
    expect(hubDouble.calls.some((c) => c.action === 'removeHub')).toBe(false);

    const buttons = alert.mock.calls[0]![2] as AlertButton[];
    buttons.find((b) => b.style === 'cancel')!.onPress?.();
    expect(hubDouble.calls.some((c) => c.action === 'removeHub')).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Remove 10.0.0.5:8090' }));
    const confirm = (alert.mock.calls[1]![2] as AlertButton[]).find(
      (b) => b.style === 'destructive',
    )!;
    await act(async () => confirm.onPress?.());
    expect(hubDouble.calls).toContainEqual({ action: 'removeHub', args: ['office'] });
    expect(screen.queryByText('10.0.0.5:8090')).toBeNull();
  });
});
