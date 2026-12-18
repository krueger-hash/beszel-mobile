import { ALERT_KINDS, alertKindSpec, checkDuration, checkThreshold, scaleFor } from './kinds';

describe('alert kinds', () => {
  it('lists every kind a 0.21.2 hub knows, with its defaults', () => {
    expect(ALERT_KINDS.map((k) => k.kind)).toEqual([
      'Status',
      'CPU',
      'CPUIOWait',
      'CPUSteal',
      'Memory',
      'Disk',
      'Bandwidth',
      'NetworkMonitorLoss',
      'NetworkMonitorCert',
      'GPU',
      'Temperature',
      'LoadAvg1',
      'LoadAvg5',
      'LoadAvg15',
      'Battery',
      'ContainerHealth',
      'SystemdFailed',
    ]);
    const defaults = Object.fromEntries(
      ALERT_KINDS.map((k) => [k.kind, [k.threshold?.default ?? null, k.duration?.default ?? null]]),
    );
    expect(defaults).toMatchObject({
      Status: [null, 10],
      CPU: [80, 10],
      LoadAvg5: [10, 10],
      Battery: [20, 10],
      NetworkMonitorLoss: [5, null],
      NetworkMonitorCert: [14, null],
      ContainerHealth: [null, 10],
      SystemdFailed: [null, null],
    });
    expect(alertKindSpec('Battery')?.threshold?.direction).toBe('below');
    expect(alertKindSpec('Status')?.meansDown).toBe(true);
    expect(alertKindSpec('SomethingNewer')).toBeNull();
  });

  it('checks thresholds against the limits the web dashboard uses', () => {
    const cpu = alertKindSpec('CPU')!.threshold!;
    expect(checkThreshold(cpu, 99)).toEqual({ ok: true, value: 99 });
    expect(checkThreshold(cpu, 100)).toEqual({ ok: false, problem: 'tooHigh' });
    expect(checkThreshold(cpu, 0.5)).toEqual({ ok: false, problem: 'tooLow' });
    expect(checkThreshold(cpu, Number.NaN)).toEqual({ ok: false, problem: 'notANumber' });
    const load = alertKindSpec('LoadAvg1')!.threshold!;
    expect(checkThreshold(load, 0.1)).toEqual({ ok: true, value: 0.1 });
    const loss = alertKindSpec('NetworkMonitorLoss')!.threshold!;
    expect(checkThreshold(loss, 0)).toEqual({ ok: true, value: 0 });
    expect(checkThreshold(loss, 99.95).ok).toBe(false);
    const cert = alertKindSpec('NetworkMonitorCert')!.threshold!;
    expect(checkThreshold(cert, 14.5)).toEqual({ ok: false, problem: 'notWhole' });
    expect(checkThreshold(cert, 366)).toEqual({ ok: false, problem: 'tooHigh' });
  });

  it('enters bandwidth in MB/s or GB/s and stores MB/s, with 1024 MB to the GB', () => {
    const bandwidth = alertKindSpec('Bandwidth')!.threshold!;
    const [mb, gb] = bandwidth.scales!;
    expect(checkThreshold(bandwidth, 2.5, gb!)).toEqual({ ok: true, value: 2560 });
    expect(checkThreshold(bandwidth, 251, mb!)).toEqual({ ok: false, problem: 'tooHigh' });
    expect(checkThreshold(bandwidth, 6, gb!)).toEqual({ ok: false, problem: 'tooHigh' });
    expect(scaleFor(bandwidth, 2048)).toBe(gb);
    expect(scaleFor(bandwidth, 100)).toBe(mb);
    expect(scaleFor(bandwidth, 2000)).toBe(mb);
  });

  it('snaps an entered threshold to its scale step, so it reopens in the same scale', () => {
    const bandwidth = alertKindSpec('Bandwidth')!.threshold!;
    const [mb, gb] = bandwidth.scales!;
    const saved = checkThreshold(bandwidth, 0.25, gb!);
    expect(saved).toEqual({ ok: true, value: 307.2 });
    expect(scaleFor(bandwidth, 307.2)).toBe(gb);
    expect(checkThreshold(bandwidth, 0.3, scaleFor(bandwidth, 307.2)!)).toEqual(saved);
    expect(checkThreshold(bandwidth, 12.44, mb!)).toEqual({ ok: true, value: 12.4 });
  });

  it('checks durations in whole minutes from 1 to 60', () => {
    const duration = alertKindSpec('CPU')!.duration!;
    expect(checkDuration(duration, 1)).toEqual({ ok: true, value: 1 });
    expect(checkDuration(duration, 60)).toEqual({ ok: true, value: 60 });
    expect(checkDuration(duration, 0)).toEqual({ ok: false, problem: 'tooLow' });
    expect(checkDuration(duration, 61)).toEqual({ ok: false, problem: 'tooHigh' });
    expect(checkDuration(duration, 1.5)).toEqual({ ok: false, problem: 'notWhole' });
  });
});
