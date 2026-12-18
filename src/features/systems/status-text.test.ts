import { testSystem } from '@/hub/testing';

import { statusText } from './status-text';

const now = Date.UTC(2026, 0, 1, 12);

describe('statusText', () => {
  it('says how long a system has been down when the hub tells when it was last seen', () => {
    expect(statusText(testSystem({ status: 'down', lastSeenAt: now - 12 * 60_000 }), now)).toBe(
      'Down for 12 min',
    );
  });

  it('says only "Down" when the hub does not tell when it was last seen', () => {
    expect(statusText(testSystem({ status: 'down', lastSeenAt: null }), now)).toBe('Down');
  });

  it('names paused and waiting systems', () => {
    expect(statusText(testSystem({ status: 'paused' }), now)).toBe('Paused');
    expect(statusText(testSystem({ status: 'pending' }), now)).toBe('Pending');
  });

  it('counts active alerts of a system that needs attention', () => {
    expect(statusText(testSystem({ activeAlertCount: 2 }), now)).toBe('2 active alerts');
  });

  it('counts containers when the hub sends them', () => {
    expect(statusText(testSystem({ containers: { running: 14, withIssues: 0 } }), now)).toBe(
      '14 containers',
    );
    expect(statusText(testSystem({ containers: { running: 3, withIssues: 1 } }), now)).toBe(
      '3 containers, 1 with problems',
    );
  });

  it('falls back to rounded uptime', () => {
    expect(statusText(testSystem({ uptimeSeconds: 42 * 86400 + 3000 }), now)).toBe('Up 42 days');
    expect(statusText(testSystem({ uptimeSeconds: 5 * 3600 + 1200 }), now)).toBe('Up 5 h');
    expect(statusText(testSystem({ uptimeSeconds: null }), now)).toBe('Up');
  });
});
