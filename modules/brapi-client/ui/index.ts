// The browser half of the pages of brapi.client. Only the web app imports this file (ADR-0027); the server half
// (who may open them) is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import { loadBrapi } from './loaders.ts';

export { messages } from './messages.ts';

export const widgets: UiWidgets = {
  'brapi-status': () => import('./StatusCard.svelte'),
};

const routes: UiRoute[] = [
  { path: '/admin/brapi', load: loadBrapi, component: () => import('./Brapi.svelte') },
];

export default routes;
