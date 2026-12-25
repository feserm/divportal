// The server half of the pages of brapi.phenotyping (DivPortal ADR-0009, section 9): who may open them. Plain data,
// so the manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry, WidgetEntry } from '@divportal/core-ui-shell/public';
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

/** brapi.phenotyping's tiles of the start page (ADR-0009, sections 7 and 8): trials to open, and the selection. */
export const PHENOTYPING_WIDGETS: WidgetEntry[] = [
  {
    id: 'brapi.phenotyping.trial-results',
    slot: 'dashboard',
    component: 'brapi-phenotyping-trial-results',
    order: 32,
    permission: PERMISSION_READ,
    label: 'phenotyping.widget.trials.title',
    description: 'phenotyping.widget.trials.about',
    icon: 'chart',
    grid: { w: 6, h: 4, minW: 4, minH: 3, maxW: 12, maxH: 8, default: { x: 6, y: 5, w: 6, h: 4 } },
  },
  {
    id: 'brapi.phenotyping.selection',
    slot: 'dashboard',
    component: 'brapi-phenotyping-selection',
    order: 33,
    permission: PERMISSION_READ,
    label: 'phenotyping.widget.selection.title',
    description: 'phenotyping.widget.selection.about',
    icon: 'check',
    grid: {
      w: 12,
      h: 3,
      minW: 6,
      minH: 2,
      maxW: 12,
      maxH: 8,
      singleton: true,
      default: { x: 0, y: 9, w: 12, h: 3 },
    },
  },
];
