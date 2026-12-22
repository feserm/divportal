// The browser half of the pages of brapi.germplasm. Only the web app imports this file; the server half (who may open
// them) is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import { loadSearch } from './loaders.ts';

export { messages } from './messages.ts';

export const widgets: UiWidgets = {};

const routes: UiRoute[] = [
  { path: '/germplasm', load: loadSearch, component: () => import('./Search.svelte') },
];

export default routes;
