import { testPackageUpdate } from '@/hub/testing';

import { buildUpdateList } from './model';
import { classifyVersionChange } from './version-change';

// Version pairs from the web dashboard's own tests (real apt, dnf, apk and xbps output).
it('judges the size of an update from its versions', () => {
  expect(classifyVersionChange('1.10.7-1', '2.0.0-1')).toBe('major');
  expect(classifyVersionChange('3.0.7-104.el9', '3.1.5-8.el9')).toBe('minor');
  expect(classifyVersionChange('3.3.0-r2', '3.3.7-r0')).toBe('patch');
  expect(classifyVersionChange('1.9.0', '1.10.0')).toBe('minor');
  expect(classifyVersionChange('2:9.2.280-1.fc42', '2:9.2.390-1.fc42')).toBe('patch');
  expect(classifyVersionChange('2.35-0ubuntu3.4', '2.35-0ubuntu3.15')).toBe('revision');
  expect(classifyVersionChange('12.3.2_1', '12.3.2_2')).toBe('revision');
  expect(classifyVersionChange(null, '1.0-1')).toBe('other');
  expect(classifyVersionChange('1.5-1', '1:1.0-1')).toBe('other');
  expect(classifyVersionChange('2025c-1.fc42', '2026b-1.fc42')).toBe('other');
  expect(classifyVersionChange('2.0~rc1-1', '2.0-1')).toBe('other');
  expect(classifyVersionChange('1.3.0-1', '1.2.9-1')).toBe('other');
});

it('lists security updates first, then bigger changes, then by name', () => {
  const rows = buildUpdateList(
    [
      testPackageUpdate({ name: 'vim', currentVersion: '9.0-1', newVersion: '9.0-2' }),
      testPackageUpdate({ name: 'zsh', currentVersion: '5.9', newVersion: '6.0' }),
      testPackageUpdate({
        name: 'curl',
        security: true,
        currentVersion: '7.8-1',
        newVersion: '7.8-2',
      }),
      testPackageUpdate({
        name: 'nginx',
        security: true,
        currentVersion: '1.2',
        newVersion: '1.3',
      }),
    ],
    '',
  );
  expect(rows.map((r) => [r.name, r.change])).toEqual([
    ['nginx', 'minor'],
    ['curl', 'revision'],
    ['zsh', 'major'],
    ['vim', 'revision'],
  ]);
});

it('searches package names and versions', () => {
  const packages = [
    testPackageUpdate({ name: 'nginx', newVersion: '1.22.1-9+deb12u1', security: true }),
    testPackageUpdate({ name: 'vim' }),
  ];
  expect(buildUpdateList(packages, 'deb12u1').map((r) => r.name)).toEqual(['nginx']);
  expect(buildUpdateList(packages, 'security').map((r) => r.name)).toEqual(['nginx']);
  expect(buildUpdateList(packages, 'VIM').map((r) => r.name)).toEqual(['vim']);
});
