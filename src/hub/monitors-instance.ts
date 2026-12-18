/** The app's one network monitors module, over the app's hub. */
import { hubCore } from './instance';
import { createMonitors, type Monitors } from './monitors';

export const monitors: Monitors = createMonitors({
  core: hubCore,
  storage: hubCore.storage,
  now: () => Date.now(),
});
