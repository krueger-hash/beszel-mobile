/** The app's disks and storage pools, over the app's one hub instance. */
import { hubCore } from './instance';
import { createStorageHealth, type StorageHealth } from './storage-health';

export const storageHealth: StorageHealth = createStorageHealth({
  core: hubCore,
  now: () => Date.now(),
});
