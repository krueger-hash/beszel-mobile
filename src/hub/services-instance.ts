/** The app's one services module and one updates module, over the app's hub. */
import { hubCore } from './instance';
import { createServices, type Services } from './services';
import { createUpdates, type Updates } from './updates';

const deps = { core: hubCore, storage: hubCore.storage, now: () => Date.now() };

export const services: Services = createServices(deps);
export const updates: Updates = createUpdates(deps);
