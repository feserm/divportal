// brapi.phenotyping: the observation variables of the BrAPI server and the results of its trials (DivPortal
// ADR-0009). It reads only through `brapi.client`, study by study within the bounds of one view, and declares every
// call it makes; it stores nothing of its own. Trials, studies and locations come from brapi.core's public service.
import type { AuthzService } from '@divportal/core-authz/public';
import type { BrapiClient } from '@divportal/brapi-client/public';
import type { ExploreService } from '@divportal/brapi-core/public';
import { defineModule } from '@divportal/kernel';
import { registerRoutes } from './routes.ts';
import { CALLS, PERMISSION_READ } from './service/calls.ts';
import { createResultsService, type ResultsService } from './service/results.ts';
import { createLiveSource, type ResultsSource } from './service/source.ts';
import { createVariablesService, type VariablesService } from './service/variables.ts';
import { settingsSchema, type BrapiPhenotypingSettings } from './settings-schema.ts';
import { PHENOTYPING_NAV, PHENOTYPING_ROUTES } from './ui/routes.ts';

export { settingsSchema, type BrapiPhenotypingSettings } from './settings-schema.ts';

export const MODULE_ID = 'brapi.phenotyping';

export interface BrapiPhenotypingModuleOptions {
  /** How long a study's frame is remembered (default 60 s); tests set 0. */
  memoMs?: number;
}

/** The services of the module, for its routes and tests. */
export interface BrapiPhenotypingInternals {
  variables: VariablesService;
  results: ResultsService;
  source: ResultsSource & { forget(): void };
}

export function createBrapiPhenotypingModule(options: BrapiPhenotypingModuleOptions = {}) {
  let service: BrapiPhenotypingInternals | undefined;
  let explore: (() => ExploreService) | undefined;
  let authz: AuthzService | undefined;
  const current = (): BrapiPhenotypingInternals => {
    if (!service) throw new Error('brapi.phenotyping: the service is not ready');
    return service;
  };

  return defineModule<BrapiPhenotypingInternals, 'core.authz' | 'brapi.client' | 'brapi.core'>({
    id: MODULE_ID,
    displayName: 'Phenotyping',
    version: '0.1.0',
    permissions: {
      [PERMISSION_READ]: { description: 'See variables, trial results and observation units' },
    },
    settings: settingsSchema,
    // ADR-0009, section 1: the views need the three lists; searches and single items are used when offered.
    brapi: {
      requires: [CALLS.variables, CALLS.units, CALLS.observations],
      optional: [
        CALLS.searchUnits,
        CALLS.searchObservations,
        CALLS.variable,
        CALLS.unit,
        CALLS.levels,
      ],
    },

    contributes: {
      'ui.routes': PHENOTYPING_ROUTES,
      'ui.nav': PHENOTYPING_NAV,
      // Every signed-in user sees all BrAPI data (CLAUDE.md, security rules); roles hide features, not data.
      'authz.defaultRole': [{ role: 'user', permissions: [PERMISSION_READ] }],
    },

    services: (ctx) => {
      const client = (): BrapiClient => ctx.deps['brapi.client'];
      const settings = async (): Promise<BrapiPhenotypingSettings> =>
        (await ctx.settings.get()) as BrapiPhenotypingSettings;
      authz = ctx.deps['core.authz'];
      explore = () => ctx.deps['brapi.core'].explore;
      const variables = createVariablesService({
        authz,
        client,
        limit: async () => (await settings()).variableLimit,
        ...(options.memoMs === undefined ? {} : { memoMs: options.memoMs }),
      });
      const source = createLiveSource({
        client,
        resultsLimit: async () => (await settings()).resultsLimit,
        ...(options.memoMs === undefined ? {} : { memoMs: options.memoMs }),
      });
      service = {
        variables,
        source,
        results: createResultsService({
          authz,
          explore,
          source: () => source,
          variables: () => variables.byId(),
        }),
      };
      return service;
    },

    routes: (r) => {
      registerRoutes(r, {
        variables: () => current().variables,
        results: () => current().results,
        explore: () => explore!(),
        allowed: (actor) => authz!.require(actor, PERMISSION_READ),
      });
    },
    ui: () => import('./ui/index.ts'),
  });
}

export default createBrapiPhenotypingModule();
