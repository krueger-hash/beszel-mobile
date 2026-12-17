import { fireEvent, render, screen } from '@testing-library/react-native';

import { SystemCard } from './system-card';
import { SystemRow } from './system-row';
import { sameSummary, type SystemSummaryProps } from './system-summary';

const nas: SystemSummaryProps = {
  id: 'nas-01',
  name: 'nas-01',
  status: 'up',
  statusText: 'Disk above 90%',
  values: { cpu: 34, memory: 61, disk: 91 },
  needsAttention: true,
  offending: ['disk'],
};

describe.each([
  ['SystemCard', SystemCard],
  ['SystemRow', SystemRow],
])('%s', (_, Component) => {
  it('reads status and values in words', async () => {
    await render(<Component {...nas} onPress={() => {}} />);
    expect(
      screen.getByRole('button', {
        name: 'nas-01, needs attention, Disk above 90%, CPU 34%, memory 61%, disk 91%',
      }),
    ).toBeOnTheScreen();
  });

  it('shows no values for a down system', async () => {
    await render(
      <Component
        id="pi"
        name="pi-garage"
        status="down"
        statusText="Down for 12 min"
        values={null}
      />,
    );
    expect(screen.getByText('Down for 12 min')).toBeOnTheScreen();
    expect(screen.queryByText('%', { exact: false })).toBeNull();
  });

  it('says when values are saved, not live', async () => {
    await render(<Component {...nas} stale />);
    expect(screen.getByLabelText(/saved data, not live/)).toBeOnTheScreen();
  });

  it('passes its id to onPress', async () => {
    const onPress = jest.fn();
    await render(<Component {...nas} onPress={onPress} />);
    fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledWith('nas-01');
  });
});

describe('sameSummary', () => {
  it('ignores new arrays with the same content', () => {
    expect(sameSummary(nas, { ...nas, values: { ...nas.values! }, offending: ['disk'] })).toBe(
      true,
    );
  });

  it('notices a changed value', () => {
    expect(sameSummary(nas, { ...nas, values: { cpu: 35, memory: 61, disk: 91 } })).toBe(false);
  });
});
