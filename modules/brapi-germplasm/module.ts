// brapi.germplasm: the germplasm of the BrAPI server, searched on the server and paged by it, and one germplasm with
// its passport, the studies it was observed in and the registry `germplasm.section` (DivPortal ADR-0006). It reads
// only through `brapi.client` and declares every call it makes; it stores nothing of its own.
import type { Actor } from '@divportal/contracts';
import {
  checkSections,
  pageSectionSchema,
  visibleSections,
  type PageSectionEntry,
  type SectionView,
} from '@divportal/contracts/sections';
import type { AuthzService } from '@divportal/core-authz/public';
import type { BrapiClient } from '@divportal/brapi-client/public';
import { defineModule } from '@divportal/kernel';
import { registerPageRoutes } from './routes-page.ts';
import { registerSearchRoutes } from './routes.ts';
import { createPageService, puisOf, type PageService } from './service/page.ts';
import type { GermplasmPuis } from './public.ts';
import {
  CALLS,
  createSearchService,
  PERMISSION_READ,
  type SearchService,
} from './service/search.ts';
import { GERMPLASM_NAV, GERMPLASM_ROUTES, GERMPLASM_WIDGETS } from './ui/routes.ts';

export const MODULE_ID = 'brapi.germplasm';

/** The registry through which modules add sections to the germplasm page (ADR-0006, section 5). */
export const GERMPLASM_SECTION_REGISTRY = 'germplasm.section';
/** brapi.core's registry of the study page (ADR-0005, section 5). */
const STUDY_SECTION_REGISTRY = 'study.section';

/** brapi.germplasm's own sections of the germplasm page; each hides when the server does not offer its call. */
const OWN_SECTIONS: PageSectionEntry[] = [
  {
    id: 'brapi.germplasm.passport',
    order: 10,
    label: 'germplasm.passport.title',
    permission: PERMISSION_READ,
    component: 'brapi-germplasm-passport',
    brapi: [CALLS.mcpd],
  },
  {
    id: 'brapi.germplasm.studies',
    order: 20,
    label: 'germplasm.studies.title',
    permission: PERMISSION_READ,
    component: 'brapi-germplasm-studies',
    brapi: [CALLS.units],
  },
];

/** The germplasm a study grew, on brapi.core's study page (ADR-0006, section 7). */
const STUDY_SECTIONS: PageSectionEntry[] = [
  {
    id: 'brapi.germplasm.in-study',
    order: 30,
    label: 'germplasm.inStudy.title',
    permission: PERMISSION_READ,
    component: 'brapi-germplasm-in-study',
    brapi: [CALLS.units],
  },
];

/** The service of the module, for its routes and tests. */
export interface BrapiGermplasmInternals {
  /** The public service (`ctx.deps['brapi.germplasm'].puis`, ADR-0009, section 1). */
  puis: GermplasmPuis;
  search: SearchService;
  page: PageService;
  /** The sections of the germplasm page that `actor` sees. */
  sections: (actor: Actor) => Promise<SectionView[]>;
}

export function createBrapiGermplasmModule() {
  let service: BrapiGermplasmInternals | undefined;
  const current = (): BrapiGermplasmInternals => {
    if (!service) throw new Error('brapi.germplasm: the service is not ready');
    return service;
  };

  return defineModule<BrapiGermplasmInternals, 'core.authz' | 'brapi.client'>({
    id: MODULE_ID,
    displayName: 'Germplasm',
    version: '0.1.0',
    permissions: {
      [PERMISSION_READ]: { description: 'Search germplasm and see its passport' },
    },
    // ADR-0006, section 1: the search and the page need `GET germplasm`; everything else is used when offered.
    brapi: {
      requires: [CALLS.germplasm],
      optional: [CALLS.search, CALLS.one, CALLS.mcpd, CALLS.units],
    },
    registries: { [GERMPLASM_SECTION_REGISTRY]: pageSectionSchema },

    contributes: {
      'ui.routes': GERMPLASM_ROUTES,
      'ui.nav': GERMPLASM_NAV,
      'ui.widget': GERMPLASM_WIDGETS,
      // Every signed-in user sees all BrAPI data (CLAUDE.md, security rules); roles hide features, not data.
      'authz.defaultRole': [{ role: 'user', permissions: [PERMISSION_READ] }],
      [GERMPLASM_SECTION_REGISTRY]: OWN_SECTIONS,
      // brapi.core is an optional dependency: without it in the profile, the kernel skips this contribution.
      [STUDY_SECTION_REGISTRY]: STUDY_SECTIONS,
    },

    services: (ctx) => {
      const client = (): BrapiClient => ctx.deps['brapi.client'];
      const authz: AuthzService = ctx.deps['core.authz'];
      const entries = ctx.registryEntries(GERMPLASM_SECTION_REGISTRY);
      checkSections(GERMPLASM_SECTION_REGISTRY, entries, ctx.permissions);
      service = {
        puis: { of: (germplasmDbIds) => puisOf(client(), germplasmDbIds) },
        search: createSearchService({ authz, client }),
        page: createPageService({
          authz,
          client, // brapi.core is an optional peer: a profile without it is valid, and `isOn` refuses a module the profile lacks.
          coreOn: async () =>
            (await ctx.modules.states()).some(
              (view) => view.id === 'brapi.core' && view.state === 'on',
            ),
        }),
        sections: (actor) =>
          visibleSections(actor, {
            entries,
            modules: ctx.modules,
            capabilities: ctx.capabilities,
            authz,
          }),
      };
      return service;
    },

    routes: (r) => {
      // The search's `/germplasm/by-pui` is registered before `/germplasm/{germplasmDbId}`.
      registerSearchRoutes(r, () => current().search);
      registerPageRoutes(r, {
        page: () => current().page,
        sections: (actor) => current().sections(actor),
      });
    },
    ui: () => import('./ui/index.ts'),
  });
}

export default createBrapiGermplasmModule();
