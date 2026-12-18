import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert as Dialog } from 'react-native';

import {
  alertsDouble,
  hubDouble,
  testAlert,
  testQuietHours,
  testSavedHub,
  testSystem,
} from '@/hub/testing';

import { AlertEditorScreen, AlertKindsScreen } from './alert-editor';
import { QuietHoursEditorScreen } from './quiet-hours-editor';
import { withSafeArea } from './test-utils';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
}));

/** Answers the next confirmation dialog with the button labelled `choice`. */
function answerDialog(choice: string) {
  return jest.spyOn(Dialog, 'alert').mockImplementationOnce((_title, _message, buttons) => {
    buttons?.find((b) => b.text === choice)?.onPress?.();
  });
}

beforeEach(() => {
  hubDouble.reset();
  alertsDouble.reset();
  jest.mocked(router.back).mockClear();
  jest.mocked(router.push).mockClear();
  jest.restoreAllMocks();
  hubDouble.set({
    hubs: [testSavedHub()],
    connection: 'live',
    dataTime: Date.now(),
    systems: [testSystem({ id: 'a', name: 'alpha' }), testSystem({ id: 'b', name: 'beta' })],
  });
});

describe('choosing a kind', () => {
  it('lists every kind with how many systems have it', async () => {
    alertsDouble.set({
      alerts: [
        testAlert({ kind: 'CPU', systemId: 'a' }),
        testAlert({ kind: 'CPU', systemId: 'b' }),
      ],
    });
    await render(withSafeArea(<AlertKindsScreen />));
    expect(screen.getByRole('button', { name: /^CPU usage.*On 2 systems$/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Status / }));
    expect(router.push).toHaveBeenCalledWith('/alerts/edit?kind=Status');
  });
});

describe('editing an alert', () => {
  it('shows which systems have it, and asks before replacing it on several', async () => {
    alertsDouble.set({
      alerts: [testAlert({ kind: 'CPU', systemId: 'a', threshold: 70, durationMinutes: 5 })],
    });
    await render(withSafeArea(<AlertEditorScreen kind="CPU" />));
    expect(screen.getByLabelText('alpha, Has this alert: 70%, 5 minutes')).toBeTruthy();
    // The existing alert's values are the starting point.
    expect(screen.getAllByDisplayValue('70')).toHaveLength(1);

    await fireEvent.press(screen.getByText('Select all'));
    await fireEvent.changeText(screen.getByLabelText('Threshold'), '92.5');
    const dialog = answerDialog('Replace');
    await fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Save');
    expect(dialog).toHaveBeenCalledWith(
      'Replace existing alerts?',
      expect.stringContaining('1 of the chosen systems'),
      expect.anything(),
      expect.anything(),
    );
    expect(alertsDouble.calls).toEqual([
      {
        action: 'saveAlerts',
        args: [
          {
            kind: 'CPU',
            threshold: 92.5,
            durationMinutes: 5,
            systemIds: ['a', 'b'],
            overwrite: true,
          },
        ],
      },
    ]);
    expect(router.back).toHaveBeenCalled();
  });

  it('keeps the input and says why when the hub refuses', async () => {
    alertsDouble.answers.saveAlerts = { ok: false, problem: 'unreachable' };
    await render(withSafeArea(<AlertEditorScreen kind="Memory" systemId="b" />));
    await fireEvent.press(screen.getByLabelText('Increase Threshold'));
    await fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText(/Can't reach this hub/)).toBeTruthy();
    expect(screen.getByDisplayValue('81')).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    expect(alertsDouble.calls[0]!.args[0]).toMatchObject({
      systemIds: ['b'],
      threshold: 81,
      durationMinutes: 10,
    });
  });

  it('refuses values outside Beszel limits before asking the hub', async () => {
    await render(withSafeArea(<AlertEditorScreen kind="CPU" systemId="a" />));
    await fireEvent.changeText(screen.getByLabelText('Threshold'), '150');
    await fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText('Enter at most 99.')).toBeTruthy();
    expect(alertsDouble.calls).toEqual([]);
  });

  it('has no threshold for the status alert', async () => {
    await render(withSafeArea(<AlertEditorScreen kind="Status" systemId="a" />));
    expect(screen.getByText(/It has no threshold/)).toBeTruthy();
    expect(screen.queryByLabelText('Threshold')).toBeNull();
    await fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Save');
    expect(alertsDouble.calls[0]!.args[0]).toMatchObject({
      kind: 'Status',
      durationMinutes: 10,
      systemIds: ['a'],
    });
  });

  it('enters bandwidth in GB/s and stores MB/s', async () => {
    await render(withSafeArea(<AlertEditorScreen kind="Bandwidth" systemId="a" />));
    await fireEvent.press(screen.getByLabelText('GB/s'));
    await fireEvent.changeText(screen.getByLabelText('Threshold'), '2');
    await fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Save');
    expect(alertsDouble.calls[0]!.args[0]).toMatchObject({ threshold: 2048 });
  });

  it('asks before removing from several systems, and not when cancelled', async () => {
    alertsDouble.set({
      alerts: [
        testAlert({ kind: 'Disk', systemId: 'a' }),
        testAlert({ kind: 'Disk', systemId: 'b' }),
      ],
    });
    await render(withSafeArea(<AlertEditorScreen kind="Disk" />));
    answerDialog('Cancel');
    await fireEvent.press(screen.getByText('Remove from 2 systems'));
    await screen.findByText('Save');
    expect(alertsDouble.calls).toEqual([]);
    answerDialog('Remove');
    await fireEvent.press(screen.getByText('Remove from 2 systems'));
    await screen.findByText('Save');
    expect(alertsDouble.calls).toEqual([
      { action: 'removeAlerts', args: [{ kind: 'Disk', systemIds: ['a', 'b'] }] },
    ]);
  });
});

describe('editing quiet hours', () => {
  it('creates a daily window in local time for one system', async () => {
    await render(withSafeArea(<QuietHoursEditorScreen id={null} />));
    await fireEvent.press(screen.getByLabelText('Every day'));
    await fireEvent.changeText(screen.getByLabelText('Start hour'), '23');
    await fireEvent.changeText(screen.getByLabelText('Start minute'), '0');
    await fireEvent.changeText(screen.getByLabelText('End hour'), '7');
    await fireEvent.changeText(screen.getByLabelText('End minute'), '0');
    await fireEvent.press(screen.getByLabelText('beta'));
    await fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Save');
    expect(alertsDouble.calls).toEqual([
      {
        action: 'saveQuietHours',
        args: [
          {
            repeat: 'daily',
            systemId: 'b',
            start: { hour: 23, minute: 0 },
            end: { hour: 7, minute: 0 },
          },
          undefined,
        ],
      },
    ]);
  });

  it('says why a window would never be quiet', async () => {
    await render(withSafeArea(<QuietHoursEditorScreen id={null} />));
    await fireEvent.press(screen.getByLabelText('Every day'));
    await fireEvent.changeText(screen.getByLabelText('End hour'), '');
    await fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText('Enter a whole number.')).toBeTruthy();
    expect(alertsDouble.calls).toEqual([]);
  });

  it('edits and deletes an existing window after asking', async () => {
    const window = testQuietHours({ id: 'q1' });
    alertsDouble.set({ quietHours: [window], quietHoursLoaded: true });
    await render(withSafeArea(<QuietHoursEditorScreen id="q1" />));
    answerDialog('Delete');
    await fireEvent.press(screen.getByText('Delete'));
    await screen.findByText('Save');
    expect(alertsDouble.calls).toEqual([{ action: 'deleteQuietHours', args: ['q1'] }]);
  });

  it('says when the window no longer exists', async () => {
    alertsDouble.set({ quietHoursLoaded: true });
    await render(withSafeArea(<QuietHoursEditorScreen id="gone" />));
    expect(screen.getByText('These quiet hours no longer exist.')).toBeTruthy();
  });
});
