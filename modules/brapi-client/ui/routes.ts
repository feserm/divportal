// The server half of the pages of brapi.client (DivPortal ADR-0004, section 12): who may open them. Plain data, so
// the manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry, WidgetEntry } from '@divportal/core-ui-shell/public';
import { PERMISSION_STATUS_READ } from '../service/serverinfo.ts';

export const BRAPI_ROUTES: RouteEntry[] = [
  { path: '/admin/brapi', permission: PERMISSION_STATUS_READ },
];

export const BRAPI_NAV: NavEntry[] = [
  {
    id: 'admin.brapi',
    label: 'nav.admin.brapi',
    path: '/admin/brapi',
    icon: 'link',
    section: 'admin',
    order: 46, // after Modules
    permission: PERMISSION_STATUS_READ,
  },
];

/** A card in the shell's page of modules (slot `admin-modules`): the server's state, with a link to its page. */
export const BRAPI_WIDGETS: WidgetEntry[] = [
  {
    id: 'brapi.client.status',
    slot: 'admin-modules',
    component: 'brapi-status',
    order: 10,
    permission: PERMISSION_STATUS_READ,
  },
];
