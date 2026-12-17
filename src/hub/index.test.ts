import { hub } from '@/hub';

it('can be imported by screen tests without a network', () => {
  expect(typeof hub.useSystemIds).toBe('function');
  expect(typeof hub.signIn).toBe('function');
});
