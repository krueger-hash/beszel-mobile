/** Real dependencies of the hub module: fetch, react-native-sse, MMKV, SecureStore, AppState. */
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { createMMKV } from 'react-native-mmkv';

import type { AppStateName, HubDeps } from './hub';
import { productionTransport } from './rn-transport';

function appStateName(state: string | null | undefined): AppStateName {
  switch (state) {
    case 'active':
    case 'background':
    case 'inactive':
    case 'extension':
      return state;
    default:
      return 'unknown';
  }
}

export function productionDeps(): HubDeps {
  const storage = createMMKV({ id: 'hub' });
  return {
    transport: productionTransport,
    storage,
    secrets: {
      get: (key) => SecureStore.getItemAsync(key),
      set: (key, value) => SecureStore.setItemAsync(key, value),
      remove: (key) => SecureStore.deleteItemAsync(key),
    },
    appState: {
      current: () => appStateName(AppState.currentState),
      subscribe(listener) {
        const subscription = AppState.addEventListener('change', (s) => listener(appStateName(s)));
        return () => subscription.remove();
      },
    },
    scheduleFrame(callback) {
      const id = requestAnimationFrame(() => callback());
      return () => cancelAnimationFrame(id);
    },
    now: () => Date.now(),
    createId: () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
  };
}
