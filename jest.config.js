/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Resolves the web builds of Reanimated and Worklets, which run without native code.
  resolver: 'react-native-reanimated/jest/resolver',
  setupFiles: ['react-native-gesture-handler/jestSetup.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/', '/tools/'],
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    // The real package needs its native module as soon as it is imported.
    '^react-native-mmkv$': '<rootDir>/src/hub/testing/react-native-mmkv.ts',
  },
};
