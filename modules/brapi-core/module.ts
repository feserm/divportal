// brapi.core: programs, trials, studies and locations of the BrAPI server, as lists with facets, and the study page
// with its registry `study.section` (DivPortal ADR-0005). It reads only through `brapi.client` and declares every call
// it makes; it stores nothing of its own.
import type { AuthzService } from '@divportal/core-authz/public';
import type { BrapiClient } from '@divportal/brapi-client/public';
import { defineModule } from '@divportal/kernel';
import { registerExploreRoutes } from './routes.ts';
import { registerStudyRoutes } from './routes-study.ts';
import { createExplore, type ExploreService } from './service/explore.ts';
import { CALLS, createLists, PERMISSION_READ, type ListsService } from './service/lists.ts';
import { createReads, type Reads } from './service/reads.ts';
import {
  checkSections,
  STUDY_SECTION_REGISTRY,
  studySectionSchema,
  visibleSections,
  type SectionView,
  type StudySectionEntry,
} from './service/sections.ts';
import { createStudyService, SECTION_CALLS, SINGLE, type StudyService } from './service/study.ts';
import { settingsSchema, type BrapiCoreSettings } from './settings-schema.ts';
import { EXPLORE_NAV, EXPLORE_WIDGETS, EXPLORE_ROUTES } from './ui/routes.ts';
import type { Actor } from '@divportal/contracts';

export { settingsSchema, type BrapiCoreSettings } from './settings-schema.ts';

export const MODULE_ID = 'brapi.core';

export interface BrapiCoreModuleOptions {
  /** How long a parsed whole list is kept in the process (default 30 s; tests use 0). */
  memoMs?: number;
}

/** The service of the module, for its routes and tests. */
export interface BrapiCoreInternals {
  /** The public service (`ctx.deps['brapi.core'].explore`, ADR-0009, section 1). */
  explore: ExploreService;
  lists: ListsService;
  reads: Reads;
  study: StudyService;
  /** The sections of the study page that `actor` sees. */
  sections: (actor: Actor) => Promise<SectionView[]>;
}

/** brapi.core's own sections of the study page; each hides when the server does not offer its call. */
const OWN_SECTIONS: StudySectionEntry[] = [
  {
    id: 'brapi.core.variables',
    order: 10,
    label: 'explore.study.variables',
    permission: PERMISSION_READ,
    component: 'brapi-core-variables',
    brapi: [SECTION_CALLS.variables],
  },
  {
    id: 'brapi.core.units',
    order: 20,
    label: 'explore.study.units',
    permission: PERMISSION_READ,
    component: 'brapi-core-units',
    brapi: [SECTION_CALLS.units],
  },
];

export function createBrapiCoreModule(options: BrapiCoreModuleOptions = {}) {
  let service: BrapiCoreInternals | undefined;
  const current = (): BrapiCoreInternals => {
    if (!service) throw new Error('brapi.core: the service is not ready');
    return service;
  };

  return defineModule<BrapiCoreInternals, 'core.authz' | 'brapi.client', never, BrapiCoreSettings>({
    id: MODULE_ID,
    displayName: 'Programs, trials, studies and locations',
    version: '0.1.0',
    permissions: {
      [PERMISSION_READ]: { description: 'Browse programs, trials, studies and locations' },
    },
    // ADR-0005, section 1. `GET studytypes` is required as the plan says; the study-type facet takes its values from
    // the studies themselves. The single-item calls are used when offered, else the filtered lists.
    brapi: {
      requires: [CALLS.programs, CALLS.trials, CALLS.studies, CALLS.locations, CALLS.studyTypes],
      optional: [
        CALLS.seasons,
        SINGLE.study,
        SINGLE.trial,
        SINGLE.program,
        SINGLE.location,
        SECTION_CALLS.variables,
        SECTION_CALLS.units,
      ],
    },
    // ADR-0005, section 5: later modules add sections to the study page.
    registries: { [STUDY_SECTION_REGISTRY]: studySectionSchema },
    settings: settingsSchema,

    contributes: {
      'ui.routes': EXPLORE_ROUTES,
      'ui.nav': EXPLORE_NAV,
      'ui.widget': EXPLORE_WIDGETS,
      // Every signed-in user sees all BrAPI data (CLAUDE.md, security rules); roles hide features, not data.
      'authz.defaultRole': [{ role: 'user', permissions: [PERMISSION_READ] }],
      [STUDY_SECTION_REGISTRY]: OWN_SECTIONS,
    },

    services: (ctx) => {
      const client = (): BrapiClient => ctx.deps['brapi.client'];
      const reads = createReads({
        client,
        limit: async () => (await ctx.settings.get()).catalogueLimit,
        ...(options.memoMs === undefined ? {} : { memoMs: options.memoMs }),
      });
      const authz: AuthzService = ctx.deps['core.authz'];
      const entries = ctx.registryEntries(STUDY_SECTION_REGISTRY);
      checkSections(STUDY_SECTION_REGISTRY, entries, ctx.permissions);
      service = {
        explore: createExplore({ client, reads }),
        reads,
        lists: createLists({ authz, client, reads }),
        study: createStudyService({ authz, client, reads }),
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
      registerExploreRoutes(r, () => current().lists);
      registerStudyRoutes(r, {
        study: () => current().study,
        sections: (actor) => current().sections(actor),
      });
    },
    ui: () => import('./ui/index.ts'),
  });
}

export default createBrapiCoreModule();
