/** The app's one containers module, over the app's hub. */
import { createContainers, type Containers } from './containers';
import { hubCore } from './instance';

export const containers: Containers = createContainers({
  core: hubCore,
  storage: hubCore.storage,
  now: () => Date.now(),
});
