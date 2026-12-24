// The browser half of the pages of brapi.phenotyping. Only the web app imports this file; the server half (who may
// open them) is `./routes.ts`, and `ui.test.ts` checks that the two agree.
import type { UiRoute, UiWidgets } from '@divportal/contracts';
import { loadVariable, loadVariables } from './loaders.ts';

export { messages } from './messages.ts';

/** The components of the module's page sections; none yet (ADR-0009, section 8). */
export const widgets: UiWidgets = {};

const routes: UiRoute[] = [
  { path: '/variables', load: loadVariables, component: () => import('./Variables.svelte') },
  {
    path: '/variables/:observationVariableDbId',
    load: loadVariable,
    component: () => import('./Variable.svelte'),
  },
];

export default routes;
