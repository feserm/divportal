// The browser half of the pages of brapi.phenotyping. Only the web app imports this file; the server half (who may
// open them) is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import {
  loadDistribution,
  loadResults,
  loadTrialList,
  loadUnit,
  loadVariable,
  loadVariables,
} from './loaders.ts';

export { messages } from './messages.ts';

/** The components of the module's page sections (`module.ts`). */
export const widgets: UiWidgets = {
  'brapi-phenotyping-trait-summary': () => import('./TraitSummarySection.svelte'),
  'brapi-phenotyping-trial-results': () => import('./TrialResultsWidget.svelte'),
  'brapi-phenotyping-selection': () => import('./SelectionWidget.svelte'),
  'brapi-phenotyping-germplasm-observations': () => import('./GermplasmObservationsSection.svelte'),
};

const routes: UiRoute[] = [
  { path: '/variables', load: loadVariables, component: () => import('./Variables.svelte') },
  {
    path: '/variables/:observationVariableDbId',
    load: loadVariable,
    component: () => import('./Variable.svelte'),
  },
  // Before `/trials/:trialDbId/results`, so `results` is not read as a DbId.
  { path: '/trials/results', load: loadTrialList, component: () => import('./TrialList.svelte') },
  {
    path: '/trials/:trialDbId/results',
    load: loadResults,
    component: () => import('./Results.svelte'),
  },
  {
    path: '/trials/:trialDbId/results/variables/:observationVariableDbId',
    load: loadDistribution,
    component: () => import('./Distribution.svelte'),
  },
  {
    path: '/observationunits/:observationUnitDbId',
    load: loadUnit,
    component: () => import('./Unit.svelte'),
  },
];

export default routes;
