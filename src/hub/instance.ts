/** The app's one hub instance. Feature modules in src/hub use `hubCore` to attach feeds. */
import { createHub, type HubCore } from './hub';
import { productionDeps } from './production';

export const hubCore: HubCore = createHub(productionDeps());
