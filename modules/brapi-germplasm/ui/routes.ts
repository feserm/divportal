// The server half of the pages of brapi.germplasm (DivPortal ADR-0006, section 8): who may open them. Plain data, so
// the manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry } from '@divportal/core-ui-shell/public';
import { PERMISSION_READ } from '../service/search.ts';

/** The search, the link by PUI and the germplasm page (reached from the search, not the menu). */
export const GERMPLASM_ROUTES: RouteEntry[] = [
  '/germplasm',
  '/germplasm/pui',
  '/germplasm/:germplasmDbId',
].map((path) => ({ path, permission: PERMISSION_READ }));

/** "Germplasm" in the section Explore, after brapi.core's Locations (order 40). */
export const GERMPLASM_NAV: NavEntry[] = [
  {
    id: 'explore.germplasm',
    label: 'nav.explore.germplasm',
    path: '/germplasm',
    icon: 'list',
    section: 'explore',
    order: 50,
    permission: PERMISSION_READ,
  },
];
