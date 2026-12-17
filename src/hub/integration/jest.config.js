/**
 * Integration tests against the demo hub (tools/demo-hub). Run with `bun run test:hub`;
 * `bun run test` never picks them up.
 *
 * Plain Node with real fetch and timers: the jest-expo preset would mock fetch.
 * @type {import('jest').Config}
 */
module.exports = {
  rootDir: '../../..',
  testMatch: ['**/src/hub/integration/**/*.integration.ts'],
  testEnvironment: 'node',
  transform: {
    '^.+\\.[jt]sx?$': [
      'babel-jest',
      { presets: ['babel-preset-expo'], caller: { name: 'metro', platform: 'android' } },
    ],
  },
  transformIgnorePatterns: ['/node_modules/(?!react-native-sse/)'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  testTimeout: 60_000,
};
