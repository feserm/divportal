// The server half of the pages of brapi.germplasm (DivPortal ADR-0006, section 8): who may open them. Plain data, so
// the manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry, WidgetEntry } from '@divportal/core-ui-shell/public';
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

/** brapi.germplasm's tile of the start page (ADR-0009, section 8): a search box that opens the search page. */
export const GERMPLASM_WIDGETS: WidgetEntry[] = [
  {
    id: 'brapi.germplasm.search',
    slot: 'dashboard',
    component: 'brapi-germplasm-search',
    order: 31,
    permission: PERMISSION_READ,
    label: 'germplasm.widget.title',
    description: 'germplasm.widget.about',
    icon: 'book',
    grid: { w: 6, h: 2, minW: 3, minH: 2, maxW: 12, maxH: 3, default: { x: 6, y: 3, w: 6, h: 2 } },
  },
];
