// brapi.germplasm: the germplasm of the BrAPI server, searched on the server and paged by it, and one germplasm with
// its passport (DivPortal ADR-0006). It reads only through `brapi.client` and declares every call it makes; it stores
// nothing of its own.
import type { AuthzService } from '@divportal/core-authz/public';
import type { BrapiClient } from '@divportal/brapi-client/public';
import { defineModule } from '@divportal/kernel';
import { registerSearchRoutes } from './routes.ts';
import {
  CALLS,
  createSearchService,
  PERMISSION_READ,
  type SearchService,
} from './service/search.ts';
import { GERMPLASM_NAV, GERMPLASM_ROUTES } from './ui/routes.ts';

export const MODULE_ID = 'brapi.germplasm';

/** The service of the module, for its routes and tests. */
export interface BrapiGermplasmInternals {
  search: SearchService;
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

    contributes: {
      'ui.routes': GERMPLASM_ROUTES,
      'ui.nav': GERMPLASM_NAV,
      // Every signed-in user sees all BrAPI data (CLAUDE.md, security rules); roles hide features, not data.
      'authz.defaultRole': [{ role: 'user', permissions: [PERMISSION_READ] }],
    },

    services: (ctx) => {
      const client = (): BrapiClient => ctx.deps['brapi.client'];
      const authz: AuthzService = ctx.deps['core.authz'];
      service = { search: createSearchService({ authz, client }) };
      return service;
    },

    routes: (r) => {
      registerSearchRoutes(r, () => current().search);
    },
    ui: () => import('./ui/index.ts'),
  });
}

export default createBrapiGermplasmModule();
