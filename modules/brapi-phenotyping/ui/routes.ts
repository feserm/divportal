// The server half of the pages of brapi.phenotyping (DivPortal ADR-0009, section 9): who may open them. Plain data,
// so the manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry } from '@divportal/core-ui-shell/public';
import { PERMISSION_READ } from '../service/calls.ts';

/** The variable list and a variable's page. */
export const PHENOTYPING_ROUTES: RouteEntry[] = [
  '/variables',
  '/variables/:observationVariableDbId',
].map((path) => ({ path, permission: PERMISSION_READ }));

/** "Variables" in the section Explore, after brapi.germplasm's Germplasm (order 50). */
export const PHENOTYPING_NAV: NavEntry[] = [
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
