// The server half of the pages of brapi.phenotyping (DivPortal ADR-0009, section 9): who may open them. Plain data,
// so the manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry } from '@divportal/core-ui-shell/public';
import { PERMISSION_READ } from '../service/calls.ts';

/** The variables, the trial results with a variable's distribution, and one observation unit. */
export const PHENOTYPING_ROUTES: RouteEntry[] = [
  '/variables',
  '/variables/:observationVariableDbId',
  '/trials/results',
  '/trials/:trialDbId/results',
  '/trials/:trialDbId/results/variables/:observationVariableDbId',
  '/observationunits/:observationUnitDbId',
].map((path) => ({ path, permission: PERMISSION_READ }));

/** "Trial results" and "Variables" in the section Explore, after brapi.germplasm's Germplasm (order 50). */
export const PHENOTYPING_NAV: NavEntry[] = [
  {
    id: 'explore.results',
    label: 'nav.explore.results',
    path: '/trials/results',
    icon: 'list',
    section: 'explore',
    order: 55,
    permission: PERMISSION_READ,
  },
  {
    id: 'explore.variables',
    label: 'nav.explore.variables',
    path: '/variables',
    icon: 'list',
    section: 'explore',
    order: 60,
    permission: PERMISSION_READ,
  },
];
