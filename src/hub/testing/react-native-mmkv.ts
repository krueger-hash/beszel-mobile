/**
 * Jest stand-in for react-native-mmkv (see jest.config.js). The real package loads its
 * native Nitro module on import; its own in-memory mock does not.
 */
export { createMockMMKV as createMMKV } from 'react-native-mmkv/lib/createMMKV/createMockMMKV';
export type { MMKV } from 'react-native-mmkv';
