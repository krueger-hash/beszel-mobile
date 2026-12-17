/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/', '/tools/'],
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    // The real package needs its native module as soon as it is imported.
    '^react-native-mmkv$': '<rootDir>/src/hub/testing/react-native-mmkv.ts',
  },
};
