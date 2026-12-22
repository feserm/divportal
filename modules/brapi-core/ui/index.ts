// The browser half of the pages of brapi.core. Only the web app imports this file; the server half (who may open them)
// is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import { loadLocations, loadPrograms, loadStudies, loadTrials } from './loaders.ts';

export { messages } from './messages.ts';

export const widgets: UiWidgets = {};

const routes: UiRoute[] = [
  { path: '/programs', load: loadPrograms, component: () => import('./Programs.svelte') },
  { path: '/trials', load: loadTrials, component: () => import('./Trials.svelte') },
  { path: '/studies', load: loadStudies, component: () => import('./Studies.svelte') },
  { path: '/locations', load: loadLocations, component: () => import('./Locations.svelte') },
];

export default routes;
