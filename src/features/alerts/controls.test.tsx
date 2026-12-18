import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';

import { NumberField, useSingleFlight } from './controls';
import { withSafeArea } from './test-utils';

describe('NumberField', () => {
  it('is one adjustable input a screen reader can swipe or type into', async () => {
    const onChange = jest.fn();
    await render(
      withSafeArea(
        <NumberField
          label="Threshold"
          value={80}
          onChange={onChange}
          step={1}
          min={1}
          max={99}
          suffix="%"
        />,
      ),
    );
    const input = screen.getByRole('adjustable', { name: 'Threshold' });
    expect(input.props.accessibilityValue).toEqual({ text: '80 %' });
    await fireEvent(input, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith(81);
    await fireEvent(input, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(79);
    await fireEvent.changeText(input, '42');
    expect(onChange).toHaveBeenLastCalledWith(42);
    expect(screen.getByRole('button', { name: 'Increase Threshold' })).toBeTruthy();
  });
});

describe('useSingleFlight', () => {
  it('ignores a second tap while the first is still saving', async () => {
    const { result } = await renderHook(() => useSingleFlight());
    let finish = () => {};
    const task = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    let first!: Promise<void>;
    await act(async () => {
      first = result.current(task);
      void result.current(task);
    });
    expect(task).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await first;
    });
    await act(async () => {
      void result.current(task);
    });
    expect(task).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it('lets the next tap through after a failed save', async () => {
    const { result } = await renderHook(() => useSingleFlight());
    await act(() =>
      expect(result.current(() => Promise.reject(new Error('x')))).rejects.toThrow('x'),
    );
    const task = jest.fn(async () => {});
    await act(() => result.current(task));
    expect(task).toHaveBeenCalledTimes(1);
  });
});
