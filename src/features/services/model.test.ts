import { testService } from '@/hub/testing';

import { buildServiceList, stateWords, toneOf } from './model';

it('puts failed services first, then changing ones, active, inactive, each by name', () => {
  const list = buildServiceList(
    [
      testService({ name: 'zsh-idle', state: 'inactive', subState: 'dead' }),
      testService({ name: 'nginx' }),
      testService({ name: 'backup', state: 'failed', subState: 'failed' }),
      testService({ name: 'apache', state: 'activating', subState: 'unknown' }),
      testService({ name: 'cron' }),
    ],
    '',
  );
  expect(list.map((s) => s.name)).toEqual(['backup', 'apache', 'cron', 'nginx', 'zsh-idle']);
});

it('searches names and state words, every word must match', () => {
  const services = [
    testService({ name: 'nginx' }),
    testService({ name: 'backup-sync', state: 'failed', subState: 'failed' }),
  ];
  expect(buildServiceList(services, 'FAILED').map((s) => s.name)).toEqual(['backup-sync']);
  expect(buildServiceList(services, 'ngi running').map((s) => s.name)).toEqual(['nginx']);
  expect(buildServiceList(services, 'ngi failed')).toEqual([]);
});

it('says the state in words, never only by colour', () => {
  expect(stateWords(testService())).toBe('Active, running');
  expect(stateWords(testService({ state: 'failed', subState: 'failed' }))).toBe('Failed');
  expect(stateWords(testService({ state: 'inactive', subState: 'dead' }))).toBe(
    'Inactive, not running',
  );
  expect(toneOf({ state: 'failed' })).toBe('down');
  expect(toneOf({ state: 'reloading' })).toBe('attention');
  expect(toneOf({ state: 'active' })).toBe('normal');
});
