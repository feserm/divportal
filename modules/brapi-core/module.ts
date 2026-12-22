// brapi.core: programs, trials, studies and locations of the BrAPI server, as lists with facets (DivPortal ADR-0005).
// It reads only through `brapi.client` and declares every call it makes; it stores nothing of its own.
import type { AuthzService } from '@divportal/core-authz/public';
import type { BrapiClient } from '@divportal/brapi-client/public';
import { defineModule } from '@divportal/kernel';
import { registerExploreRoutes } from './routes.ts';
import { CALLS, createLists, PERMISSION_READ, type ListsService } from './service/lists.ts';
import { createReads, type Reads } from './service/reads.ts';
import { settingsSchema, type BrapiCoreSettings } from './settings-schema.ts';
import { EXPLORE_NAV, EXPLORE_ROUTES } from './ui/routes.ts';

export { settingsSchema, type BrapiCoreSettings } from './settings-schema.ts';

export const MODULE_ID = 'brapi.core';

export interface BrapiCoreModuleOptions {
  /** How long a parsed whole list is kept in the process (default 30 s; tests use 0). */
  memoMs?: number;
}

/** The service of the module, for its routes and tests. */
export interface BrapiCoreInternals {
  lists: ListsService;
  reads: Reads;
}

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
    // the studies themselves.
    brapi: {
      requires: [CALLS.programs, CALLS.trials, CALLS.studies, CALLS.locations, CALLS.studyTypes],
      optional: [CALLS.seasons],
    },
    settings: settingsSchema,

    contributes: {
      'ui.routes': EXPLORE_ROUTES,
      'ui.nav': EXPLORE_NAV,
      // Every signed-in user sees all BrAPI data (CLAUDE.md, security rules); roles hide features, not data.
      'authz.defaultRole': [{ role: 'user', permissions: [PERMISSION_READ] }],
    },

    services: (ctx) => {
      const client = (): BrapiClient => ctx.deps['brapi.client'];
      const reads = createReads({
        client,
        limit: async () => (await ctx.settings.get()).catalogueLimit,
        ...(options.memoMs === undefined ? {} : { memoMs: options.memoMs }),
      });
      const authz: AuthzService = ctx.deps['core.authz'];
      service = { reads, lists: createLists({ authz, client, reads }) };
      return service;
    },

    routes: (r) => registerExploreRoutes(r, () => current().lists),
    ui: () => import('./ui/index.ts'),
  });
}

export default createBrapiCoreModule();
