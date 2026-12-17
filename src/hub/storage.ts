/**
 * Where the hub module keeps things: secrets (auth tokens) in secure storage,
 * everything else in a fast key-value store that can be read synchronously at start.
 */
import type { AlertRecord, SystemDetailsRecord, SystemRecord } from './records';
import type { SavedHub } from './types';

/** Synchronous key-value store; MMKV in the app. Never holds secrets. */
export interface KeyValueStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): boolean;
  getAllKeys(): string[];
}

/** Asynchronous secret store; expo-secure-store in the app. */
export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

const HUBS_KEY = 'hubs.v1';
const hubPrefix = (hubId: string) => `hub.${hubId}.`;
const systemsKey = (hubId: string) => `${hubPrefix(hubId)}systems.v1`;

export const tokenKey = (hubId: string) => `hub.${hubId}.token`;

export interface SavedHubs {
  hubs: SavedHub[];
  activeHubId: string | null;
}

export interface CachedSystems {
  /** When the data was last known to be current, in ms since the epoch. */
  savedAt: number;
  systems: SystemRecord[];
  details: SystemDetailsRecord[];
  alerts: AlertRecord[];
}

function readJson<T>(store: KeyValueStore, key: string): T | null {
  const text = store.getString(key);
  if (text === undefined) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function readSavedHubs(store: KeyValueStore): SavedHubs {
  const saved = readJson<SavedHubs>(store, HUBS_KEY);
  if (!saved || !Array.isArray(saved.hubs)) return { hubs: [], activeHubId: null };
  const activeHubId = saved.hubs.some((h) => h.id === saved.activeHubId)
    ? saved.activeHubId
    : (saved.hubs[0]?.id ?? null);
  return { hubs: saved.hubs, activeHubId };
}

export function writeSavedHubs(store: KeyValueStore, saved: SavedHubs): void {
  store.set(HUBS_KEY, JSON.stringify(saved));
}

export function readCachedSystems(store: KeyValueStore, hubId: string): CachedSystems | null {
  const cached = readJson<CachedSystems>(store, systemsKey(hubId));
  if (!cached || !Array.isArray(cached.systems) || typeof cached.savedAt !== 'number') return null;
  return {
    savedAt: cached.savedAt,
    systems: cached.systems,
    details: cached.details ?? [],
    alerts: cached.alerts ?? [],
  };
}

export function writeCachedSystems(store: KeyValueStore, hubId: string, data: CachedSystems): void {
  store.set(systemsKey(hubId), JSON.stringify(data));
}

/** Removes everything cached for a hub. */
export function clearHubData(store: KeyValueStore, hubId: string): void {
  const prefix = hubPrefix(hubId);
  for (const key of store.getAllKeys()) {
    if (key.startsWith(prefix)) store.remove(key);
  }
}
