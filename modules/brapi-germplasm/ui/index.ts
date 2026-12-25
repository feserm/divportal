// The browser half of the pages of brapi.germplasm. Only the web app imports this file; the server half (who may open
// them) is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import { loadGermplasm, loadPui, loadSearch } from './loaders.ts';

export { messages } from './messages.ts';

/** The components of brapi.germplasm's `germplasm.section` and `study.section` entries (`module.ts`). */
export const widgets: UiWidgets = {
  'brapi-germplasm-search': () => import('./SearchWidget.svelte'),
  'brapi-germplasm-passport': () => import('./PassportSection.svelte'),
  'brapi-germplasm-studies': () => import('./StudiesSection.svelte'),
  'brapi-germplasm-in-study': () => import('./InStudySection.svelte'),
};

const routes: UiRoute[] = [
  { path: '/germplasm', load: loadSearch, component: () => import('./Search.svelte') },
  // Before `/germplasm/:germplasmDbId`, so `pui` is not read as a DbId.
  { path: '/germplasm/pui', load: loadPui, component: () => import('./Pui.svelte') },
  {
    path: '/germplasm/:germplasmDbId',
    load: loadGermplasm,
    component: () => import('./Germplasm.svelte'),
  },
];

export default routes;
