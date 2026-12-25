// The server half of the pages of brapi.core (DivPortal ADR-0005, section 8): who may open them. Plain data, so the
// manifest can use it without loading Svelte. The browser half (`./index.ts`) lists the same paths with their
// components, and `ui.test.ts` checks that the two agree.
import type { NavEntry, RouteEntry, WidgetEntry } from '@divportal/core-ui-shell/public';
import { PERMISSION_READ } from '../service/lists.ts';

export const EXPLORE_PATHS = ['/programs', '/trials', '/studies', '/locations'] as const;

/** The lists, and the study page (reached from the list, not the menu). */
export const EXPLORE_ROUTES: RouteEntry[] = [...EXPLORE_PATHS, '/studies/:studyDbId'].map(
  (path) => ({ path, permission: PERMISSION_READ }),
);

const icons: Record<(typeof EXPLORE_PATHS)[number], string> = {
  '/programs': 'list',
  '/trials': 'list',
  '/studies': 'book',
  '/locations': 'dot',
};

/** The section "Explore", right after the start page. */
export const EXPLORE_NAV: NavEntry[] = EXPLORE_PATHS.map((path, index) => ({
  id: `explore.${path.slice(1)}`,
  label: `nav.explore.${path.slice(1)}`,
  path,
  icon: icons[path],
  section: 'explore',
  order: 10 + index * 10,
  permission: PERMISSION_READ,
}));

/** brapi.core's tile of the start page (ADR-0009, section 8): the studies that started last. */
export const EXPLORE_WIDGETS: WidgetEntry[] = [
  {
    id: 'brapi.core.recent-studies',
    slot: 'dashboard',
    component: 'brapi-core-recent-studies',
    order: 30,
    permission: PERMISSION_READ,
    label: 'core.widget.recent.title',
    description: 'core.widget.recent.about',
    icon: 'list',
    grid: { w: 6, h: 4, minW: 4, minH: 3, maxW: 12, maxH: 8, default: { x: 0, y: 3, w: 6, h: 4 } },
  },
];
