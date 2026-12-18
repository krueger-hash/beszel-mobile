import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { hubDouble, testSavedHub, testSystem } from '@/hub/testing';
import { dark, light } from '@/theme/tokens';

import { writeSystemsLayout } from './preferences';
import { SystemsScreen } from './systems-screen';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());

/** Ids of every SystemCard render, to check that cells skip unchanged systems. */
const cardRenders: string[] = [];
jest.mock('@/components/system-card', () => {
  const actual = jest.requireActual('@/components/system-card');
  return {
    SystemCard: (props: { id: string }) => {
      cardRenders.push(props.id);
      return <actual.SystemCard {...props} />;
    },
  };
});
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const MINUTE = 60_000;

const props = () => ({
  onOpenSystem: jest.fn(),
  onAddHub: jest.fn(),
  onSignInAgain: jest.fn(),
});

const systems = () => [
  testSystem({ id: 'web', name: 'web-fra-1', uptimeSeconds: 3 * 86400 + 500 }),
  testSystem({ id: 'nas', name: 'nas-01', activeAlertCount: 1 }),
  testSystem({ id: 'pi', name: 'pi-garage', status: 'down' }),
  testSystem({ id: 'db', name: 'db-primary', status: 'paused' }),
];

/** Names of the systems on screen, in order, from their spoken labels. */
const shownNames = () =>
  screen
    .getAllByRole('button')
    .map((b) => String(b.props.accessibilityLabel ?? ''))
    .filter((label) => /^(web|nas|pi|db)-/.test(label))
    .map((label) => label.split(',')[0]);

const refreshControl = () =>
  screen.container.queryAll(
    (node) => typeof node.props.refreshControl?.props.onRefresh === 'function',
  )[0]!.props.refreshControl;

const pull = () => act(async () => refreshControl().props.onRefresh());

/** Whether an element sits inside another element that screen readers treat as one. */
const insideAccessibleParent = (node: { parent: unknown; props: Record<string, unknown> }) => {
  let parent = node.parent as typeof node | null;
  while (parent) {
    if (parent.props.accessible || parent.props.accessibilityRole === 'button') return true;
    parent = parent.parent as typeof node | null;
  }
  return false;
};

beforeEach(() => {
  hubDouble.reset();
  writeSystemsLayout('cards');
  hubDouble.set({ hubs: [testSavedHub({ label: 'Homelab' })], connection: 'live' });
});

describe('SystemsScreen', () => {
  it('shows the hub, a summary and the systems with trouble first', async () => {
    hubDouble.set({ systems: systems() });
    await render(<SystemsScreen {...props()} />);
    expect(screen.getByRole('button', { name: 'Hub Homelab' })).toBeOnTheScreen();
    expect(screen.getByText('1 down, 1 needs attention, 1 up, 1 paused')).toBeOnTheScreen();
    expect(shownNames()).toEqual(['pi-garage', 'nas-01', 'db-primary', 'web-fra-1']);
  });

  it('says each status in words', async () => {
    hubDouble.set({ systems: systems() });
    await render(<SystemsScreen {...props()} />);
    expect(screen.getByText('Down')).toBeOnTheScreen();
    expect(screen.getByText('1 active alert')).toBeOnTheScreen();
    expect(screen.getByText('Paused')).toBeOnTheScreen();
    expect(screen.getByText('Up 3 days')).toBeOnTheScreen();
  });

  it('opens a system when tapped', async () => {
    hubDouble.set({ systems: systems() });
    const p = props();
    await render(<SystemsScreen {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: /^nas-01,/ }));
    expect(p.onOpenSystem).toHaveBeenCalledWith('nas');
  });

  it('searches by name and says when nothing matches', async () => {
    hubDouble.set({ systems: systems() });
    await render(<SystemsScreen {...props()} />);
    await fireEvent.changeText(screen.getByLabelText('Search systems'), 'NAS');
    expect(shownNames()).toEqual(['nas-01']);
    await fireEvent.changeText(screen.getByLabelText('Search systems'), 'mars');
    expect(screen.getByText('No matching systems')).toBeOnTheScreen();
    expect(screen.getByText('No system name contains “mars”.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Show all systems' }));
    expect(shownNames()).toHaveLength(4);
  });

  it('remembers the compact list', async () => {
    hubDouble.set({ systems: systems() });
    await render(<SystemsScreen key="first" {...props()} />);
    expect(
      screen.getByRole('button', { name: 'Show as ring cards', selected: true }),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Show as compact list' }));
    expect(
      screen.getByRole('button', { name: 'Show as compact list', selected: true }),
    ).toBeOnTheScreen();
    // A new screen, as after leaving the app.
    await screen.rerender(<SystemsScreen key="second" {...props()} />);
    expect(
      screen.getByRole('button', { name: 'Show as compact list', selected: true }),
    ).toBeOnTheScreen();
    expect(shownNames()).toHaveLength(4);
  });

  it('re-renders only the cell of a system that changed', async () => {
    hubDouble.set({ systems: systems() });
    await render(<SystemsScreen {...props()} />);
    cardRenders.length = 0;
    await act(async () =>
      hubDouble.updateSystem('web', {
        usage: { ...systems()[0]!.usage, cpuPercent: 77 },
      }),
    );
    expect(cardRenders).toEqual(['web']);
    // A change too small to show re-renders nothing.
    cardRenders.length = 0;
    await act(async () =>
      hubDouble.updateSystem('web', { usage: { ...systems()[0]!.usage, cpuPercent: 77.2 } }),
    );
    expect(cardRenders).toEqual([]);
  });

  it('lets screen readers reach every row of the hub list', async () => {
    hubDouble.set({
      hubs: [
        testSavedHub({ id: 'a', label: 'Homelab' }),
        testSavedHub({ id: 'b', label: 'Office' }),
      ],
      activeHubId: 'a',
      systems: systems(),
    });
    await render(<SystemsScreen {...props()} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Hub Homelab' }));
    for (const name of ['Homelab', 'Office', 'Add a hub', 'Close']) {
      expect(insideAccessibleParent(screen.getByRole('button', { name }))).toBe(false);
    }
    // The backdrop's colour is the theme's token, whichever theme is on.
    const backdrop = StyleSheet.flatten(screen.getByRole('button', { name: 'Close' }).props.style);
    expect([dark.backdrop, light.backdrop]).toContain(backdrop.backgroundColor);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('button', { name: 'Office' })).toBeNull();
  });

  it('starts with an empty search after switching hubs', async () => {
    hubDouble.set({
      hubs: [
        testSavedHub({ id: 'a', label: 'Homelab' }),
        testSavedHub({ id: 'b', label: 'Office' }),
      ],
      activeHubId: 'a',
      systems: systems(),
    });
    await render(<SystemsScreen {...props()} />);
    await fireEvent.changeText(screen.getByLabelText('Search systems'), 'nas');
    await act(async () => hubDouble.set({ activeHubId: 'b' }));
    expect(screen.getByLabelText('Search systems').props.value).toBe('');
    expect(shownNames()).toHaveLength(4);
  });

  it('switches hubs from the hub name', async () => {
    hubDouble.set({
      hubs: [
        testSavedHub({ id: 'a', label: 'Homelab' }),
        testSavedHub({ id: 'b', label: 'Office' }),
      ],
      activeHubId: 'a',
      systems: systems(),
    });
    const p = props();
    await render(<SystemsScreen {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Hub Homelab' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Office' }));
    expect(hubDouble.calls).toContainEqual({ action: 'switchHub', args: ['b'] });
    await fireEvent.press(screen.getByRole('button', { name: 'Hub Office' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add a hub' }));
    expect(p.onAddHub).toHaveBeenCalled();
  });

  it('counts how long a system has been down on a clock', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 0, 1, 12), doNotFake: ['queueMicrotask'] });
    try {
      hubDouble.set({
        systems: [
          testSystem({
            id: 'pi',
            name: 'pi-garage',
            status: 'down',
            lastSeenAt: Date.now() - 12 * MINUTE,
          }),
        ],
      });
      await render(<SystemsScreen {...props()} />);
      await act(async () => jest.advanceTimersByTime(10));
      expect(screen.getByText('Down for 12 min')).toBeOnTheScreen();
      await act(async () => jest.advanceTimersByTime(MINUTE));
      expect(screen.getByText('Down for 13 min')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  describe('states', () => {
    it('gives the age of the data while reconnecting', async () => {
      hubDouble.set({
        connection: 'reconnecting',
        dataTime: Date.now() - 2 * MINUTE,
        systems: systems(),
      });
      await render(<SystemsScreen {...props()} />);
      expect(screen.getByText('Updated 2 min ago · Reconnecting…')).toBeOnTheScreen();
    });

    it('shows skeletons while the first data loads', async () => {
      hubDouble.set({ connection: 'connecting', dataTime: null, systems: [] });
      await render(<SystemsScreen {...props()} />);
      expect(screen.getAllByLabelText('Loading').length).toBeGreaterThan(0);
    });

    it('says when the hub has no systems', async () => {
      hubDouble.set({ connection: 'live', dataTime: Date.now(), systems: [] });
      await render(<SystemsScreen {...props()} />);
      expect(screen.getByText('No systems yet')).toBeOnTheScreen();
    });

    it('marks saved data with its age while the hub is unreachable', async () => {
      hubDouble.set({
        connection: 'unreachable',
        dataTime: Date.now() - 5 * MINUTE,
        systems: systems(),
      });
      await render(<SystemsScreen {...props()} />);
      expect(screen.getByText('Saved data from 5 min ago')).toBeOnTheScreen();
      expect(screen.getAllByLabelText(/saved data, not live/).length).toBe(4);
      await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
      expect(hubDouble.calls).toContainEqual({ action: 'refresh', args: [] });
    });

    it('shows saved data at once while updating', async () => {
      hubDouble.set({
        connection: 'connecting',
        dataTime: Date.now() - 2 * MINUTE,
        systems: systems(),
      });
      await render(<SystemsScreen {...props()} />);
      expect(screen.getByText('Updated 2 min ago · Updating…')).toBeOnTheScreen();
      expect(shownNames()).toHaveLength(4);
    });

    it('offers to try again when the hub cannot be reached and nothing is saved', async () => {
      hubDouble.set({ connection: 'unreachable', dataTime: null, systems: [] });
      await render(<SystemsScreen {...props()} />);
      expect(screen.getByText("Can't reach this hub")).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(hubDouble.calls).toContainEqual({ action: 'refresh', args: [] });
    });

    it('says when live updates do not get through', async () => {
      hubDouble.set({ connection: 'polling', dataTime: Date.now() - MINUTE, systems: systems() });
      await render(<SystemsScreen {...props()} />);
      expect(
        screen.getByText(/Updated 1 min ago\. Live updates are not getting through/),
      ).toBeOnTheScreen();
    });

    it('asks to sign in again when the sign-in expired', async () => {
      hubDouble.set({
        hubs: [testSavedHub({ id: 'hub1', label: 'Homelab', signInRequired: true })],
        connection: 'signInRequired',
        dataTime: Date.now() - 3 * MINUTE,
        systems: systems(),
      });
      const p = props();
      await render(<SystemsScreen {...p} />);
      expect(screen.getByText('Your sign-in to this hub has expired.')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in again' }));
      expect(p.onSignInAgain).toHaveBeenCalledWith('hub1');
    });

    it('refreshes when pulled', async () => {
      hubDouble.set({ systems: systems() });
      await render(<SystemsScreen {...props()} />);
      await pull();
      expect(hubDouble.calls).toContainEqual({ action: 'refresh', args: [] });
      expect(refreshControl().props.refreshing).toBe(true);
    });

    it('does not reload or spin when pulled while sign-in is needed', async () => {
      hubDouble.set({
        hubs: [testSavedHub({ signInRequired: true })],
        connection: 'signInRequired',
        dataTime: Date.now() - MINUTE,
        systems: systems(),
      });
      await render(<SystemsScreen {...props()} />);
      await pull();
      expect(hubDouble.calls).not.toContainEqual({ action: 'refresh', args: [] });
      expect(refreshControl().props.refreshing).toBe(false);
    });
  });
});
