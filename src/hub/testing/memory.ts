/** In-memory stand-ins for MMKV, SecureStore and AppState in tests. */
import type { AppStateName, AppStateSource } from '../hub';
import type { KeyValueStore, SecretStore } from '../storage';

export class MemoryStorage implements KeyValueStore {
  readonly data = new Map<string, string>();
  getString(key: string) {
    return this.data.get(key);
  }
  set(key: string, value: string) {
    this.data.set(key, value);
  }
  remove(key: string) {
    return this.data.delete(key);
  }
  getAllKeys() {
    return [...this.data.keys()];
  }
}

export class MemorySecrets implements SecretStore {
  readonly data = new Map<string, string>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async set(key: string, value: string) {
    this.data.set(key, value);
  }
  async remove(key: string) {
    this.data.delete(key);
  }
}

export class FakeAppState implements AppStateSource {
  private listeners = new Set<(state: AppStateName) => void>();
  constructor(private state: AppStateName = 'active') {}
  current() {
    return this.state;
  }
  subscribe(listener: (state: AppStateName) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  set(state: AppStateName) {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}
