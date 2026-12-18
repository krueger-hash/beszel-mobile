/** The app's chart history, over the app's one hub instance and its store. */
import { createHistory, type History } from './history';
import { hubCore } from './instance';

export const history: History = createHistory({ core: hubCore, now: () => Date.now() });
