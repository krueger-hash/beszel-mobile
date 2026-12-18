import { setFormatLocale } from '@/components/format';
import { testMonitor } from '@/hub/testing/monitors';

import {
  certificateWords,
  formatLoss,
  formatResponse,
  monitorLabel,
  sortMonitors,
  statusWords,
  targetLabel,
  toneOf,
} from './model';

const DAY = 86_400_000;
const now = 1_800_000_000_000;

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

it('labels targets as the web dashboard does', () => {
  expect(targetLabel({ kind: 'https', target: 'https://shop.example.com', port: null })).toBe(
    'shop.example.com',
  );
  expect(targetLabel({ kind: 'tcp', target: 'db.internal', port: 5432 })).toBe('db.internal:5432');
  expect(targetLabel({ kind: 'tcp', target: '::1', port: 22 })).toBe('[::1]:22');
  expect(monitorLabel(testMonitor({ name: 'Shop', target: 'x' }))).toBe('Shop');
});

it('prints response times and loss with the dashboard precision', () => {
  expect(formatResponse(0.85)).toBe('850 μs');
  expect(formatResponse(4.412)).toBe('4.41 ms');
  expect(formatResponse(14.2)).toBe('14.2 ms');
  expect(formatResponse(211.7)).toBe('212 ms');
  expect(formatResponse(1204)).toBe('1.2 s');
  expect(formatLoss(0)).toBe('0%');
  expect(formatLoss(0.8333)).toBe('0.83%');
  expect(formatLoss(25)).toBe('25%');
});

it('marks down, high loss and a near certificate, and mutes what is not checked', () => {
  expect(toneOf(testMonitor({ status: 'down' }), 'up', now)).toBe('down');
  expect(toneOf(testMonitor({ loss1hPercent: 25 }), 'up', now)).toBe('attention');
  expect(toneOf(testMonitor({ loss1hPercent: 5 }), 'up', now)).toBe('normal');
  const soon = { expiresAt: now + 10 * DAY, issuer: null };
  expect(toneOf(testMonitor({ certificate: soon }), 'up', now)).toBe('attention');
  expect(toneOf(testMonitor({ status: 'down' }), 'down', now)).toBe('muted');
  expect(toneOf(testMonitor({ status: 'paused' }), 'up', now)).toBe('muted');
  expect(statusWords(testMonitor({ status: 'down' }), 'down')).toBe(
    'Not checked: the system is down',
  );
  expect(statusWords(testMonitor({ responseMs: 4.41 }), 'up')).toBe('Up · 4.41 ms');
});

it('says when a certificate expires', () => {
  expect(certificateWords(now + 23 * DAY + 1000, now)).toBe('Expires in 23 days');
  expect(certificateWords(now + 1000, now)).toBe('Expires today');
  expect(certificateWords(now - 3 * DAY, now)).toBe('Expired 3 days ago');
  expect(certificateWords(now - 1.2 * DAY, now)).toBe('Expired 1 day ago');
  expect(certificateWords(now - 0.5 * DAY, now)).toBe('Expired today');
});

it('has the dashboard’s three certificate levels: under 7 days or expired, under 14, the rest', () => {
  const cert = (days: number) =>
    testMonitor({ certificate: { expiresAt: now + days * DAY, issuer: null } });
  expect(toneOf(cert(-2), 'up', now)).toBe('critical');
  expect(toneOf(cert(6.5), 'up', now)).toBe('critical');
  expect(toneOf(cert(7.5), 'up', now)).toBe('attention');
  expect(toneOf(cert(13.5), 'up', now)).toBe('attention');
  expect(toneOf(cert(14.5), 'up', now)).toBe('normal');
});

it('mutes a monitor whose system the hub does not list', () => {
  expect(toneOf(testMonitor({ status: 'down' }), undefined, now)).toBe('muted');
  expect(statusWords(testMonitor({ status: 'down' }), undefined)).toBe(
    'Not checked: its system is not on this hub',
  );
});

it('sorts problems first: down, then near certificates, then loss, then the rest', () => {
  const list = [
    testMonitor({ id: 'paused', target: 'a', status: 'paused' }),
    testMonitor({ id: 'fine', target: 'b' }),
    testMonitor({
      id: 'soon',
      target: 'a',
      certificate: { expiresAt: now + 10 * DAY, issuer: null },
    }),
    testMonitor({ id: 'cert', target: 'c', certificate: { expiresAt: now + DAY, issuer: null } }),
    testMonitor({ id: 'down', target: 'd', status: 'down' }),
    testMonitor({ id: 'lossy', target: 'b', loss1hPercent: 40 }),
  ];
  expect(sortMonitors(list, () => 'up', now).map((m) => m.id)).toEqual([
    'down',
    'cert',
    'soon',
    'lossy',
    'fine',
    'paused',
  ]);
});
