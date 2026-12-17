import { renderHook } from '@testing-library/react-native';

import { sameNumbers, sameSeries, useStable, useStableFormatter } from './stable';

const series = (values: number[], color = '#f00') => [{ label: 'CPU', color, values }];

describe('sameSeries', () => {
  it('compares labels, colours and values, not identities', () => {
    expect(sameSeries(series([1, 2]), series([1, 2]))).toBe(true);
    expect(sameSeries(series([1, 2]), series([1, 3]))).toBe(false);
    expect(sameSeries(series([1, 2]), series([1, 2], '#0f0'))).toBe(false);
    expect(sameNumbers([1, null], [1, null])).toBe(true);
  });
});

describe('useStable', () => {
  it('keeps the first of equal values across renders', async () => {
    const first = series([1, 2]);
    const { result, rerender } = await renderHook(
      ({ value }: { value: ReturnType<typeof series> }) => useStable(value, sameSeries),
      {
        initialProps: { value: first },
      },
    );
    await rerender({ value: series([1, 2]) });
    expect(result.current).toBe(first);
    const changed = series([1, 3]);
    await rerender({ value: changed });
    expect(result.current).toBe(changed);
  });
});

describe('useStableFormatter', () => {
  it('keeps an inline formatter that formats the same, and swaps one that does not', async () => {
    const first = (v: number) => `${v} °C`;
    const { result, rerender } = await renderHook(
      ({ format }: { format: (v: number) => string }) => useStableFormatter(format),
      {
        initialProps: { format: first },
      },
    );
    await rerender({ format: (v: number) => `${v} °C` });
    expect(result.current).toBe(first);
    const fahrenheit = (v: number) => `${v * 1.8 + 32} °F`;
    await rerender({ format: fahrenheit });
    expect(result.current).toBe(fahrenheit);
  });
});
