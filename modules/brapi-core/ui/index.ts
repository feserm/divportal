// The browser half of the pages of brapi.core. Only the web app imports this file; the server half (who may open them)
// is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import { loadLocations, loadPrograms, loadStudies, loadTrials } from './loaders.ts';
import { loadStudy } from './study-loader.ts';

export { messages } from './messages.ts';

/** The components of brapi.core's own `study.section` entries (`module.ts`) and of its tile of the start page. */
export const widgets: UiWidgets = {
  'brapi-core-variables': () => import('./VariablesSection.svelte'),
  'brapi-core-units': () => import('./UnitsSection.svelte'),
  'brapi-core-recent-studies': () => import('./RecentStudiesWidget.svelte'),
};

const routes: UiRoute[] = [
  { path: '/programs', load: loadPrograms, component: () => import('./Programs.svelte') },
  { path: '/trials', load: loadTrials, component: () => import('./Trials.svelte') },
  { path: '/studies', load: loadStudies, component: () => import('./Studies.svelte') },
  { path: '/locations', load: loadLocations, component: () => import('./Locations.svelte') },
  { path: '/studies/:studyDbId', load: loadStudy, component: () => import('./Study.svelte') },
];

export default routes;
