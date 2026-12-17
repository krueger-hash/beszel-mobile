import { fireEvent, render, screen } from '@testing-library/react-native';

import { StatusSummary, statusParts } from './status-summary';
import { TimeRangePicker } from './time-range-picker';
import { SystemCardSkeleton } from './skeleton';
import { Toggle } from './toggle';

describe('StatusSummary', () => {
  it('lists trouble first and leaves out zero counts', async () => {
    await render(<StatusSummary counts={{ down: 1, needsAttention: 1, up: 5, paused: 1 }} />);
    expect(screen.getByText('1 down, 1 needs attention, 5 up, 1 paused')).toBeOnTheScreen();
    expect(
      statusParts({ down: 0, needsAttention: 2, up: 3, paused: 0 }).map((p) => p.text),
    ).toEqual(['2 need attention', '3 up']);
  });
});

describe('TimeRangePicker', () => {
  it('speaks ranges in words and reports a new choice', async () => {
    const onChange = jest.fn();
    await render(<TimeRangePicker value="1h" onChange={onChange} />);
    expect(screen.getByRole('tab', { name: 'last hour', selected: true })).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('tab', { name: 'last week' }));
    expect(onChange).toHaveBeenCalledWith('1w');
  });
});

describe('Toggle', () => {
  it('is a switch that flips its value', async () => {
    const onChange = jest.fn();
    await render(<Toggle value onChange={onChange} accessibilityLabel="Quiet hours" />);
    const toggle = screen.getByRole('switch', { name: 'Quiet hours' });
    expect(toggle).toBeChecked();
    fireEvent.press(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe('SystemCardSkeleton', () => {
  it('tells screen readers it is loading', async () => {
    await render(<SystemCardSkeleton />);
    expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
  });
});
