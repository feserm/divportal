// brapi.phenotyping: the observation variables of the BrAPI server and the results of its trials (DivPortal
// ADR-0009). It reads only through `brapi.client`, study by study within the bounds of one view, and declares every
// call it makes; it stores nothing of its own. Trials, studies and locations come from brapi.core's public service.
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
import type { ExploreService } from '@divportal/brapi-core/public';
import type {} from '@divportal/brapi-germplasm/public';
import { defineModule } from '@divportal/kernel';
import { registerRoutes } from './routes.ts';
import { CALLS, PERMISSION_READ } from './service/calls.ts';
import { createDistributionService, type DistributionService } from './service/distribution.ts';
import {
  createGermplasmObservationsService,
  type GermplasmObservationsService,
} from './service/germplasm-observations.ts';
import { createResultsService, type ResultsService } from './service/results.ts';
import { createTraitSummaryService, type TraitSummaryService } from './service/trait-summary.ts';
import { createUnitService, type UnitService } from './service/unit.ts';
import type { PuiLookup } from './service/puis.ts';
import { createLiveSource, type ResultsSource } from './service/source.ts';
import { createVariablesService, type VariablesService } from './service/variables.ts';
import { settingsSchema, type BrapiPhenotypingSettings } from './settings-schema.ts';
import { PHENOTYPING_NAV, PHENOTYPING_ROUTES, PHENOTYPING_WIDGETS } from './ui/routes.ts';

export { settingsSchema, type BrapiPhenotypingSettings } from './settings-schema.ts';

export const MODULE_ID = 'brapi.phenotyping';

/** brapi.core's registry of the study page (ADR-0005, section 5). */
const STUDY_SECTION_REGISTRY = 'study.section';

/** "Trait summary" on brapi.core's study page (ADR-0009, section 8), after its "Variables observed" (order 10). */
const STUDY_SECTIONS: PageSectionEntry[] = [
  {
    id: 'brapi.phenotyping.trait-summary',
    order: 15,
    label: 'phenotyping.traitSummary.title',
    permission: PERMISSION_READ,
    component: 'brapi-phenotyping-trait-summary',
    // No `brapi` list: the section reads only calls the module requires, so it shows whenever the module is on.
  },
];

const GERMPLASM_SECTION_REGISTRY = 'germplasm.section';

/** The registry through which modules add sections to the variable page (ADR-0009, section 8). */
export const VARIABLE_SECTION_REGISTRY = 'variable.section';

/**
 * "Observations of this germplasm" on brapi.germplasm's page (ADR-0009, section 8), after its "Studies" (order 20).
 * brapi.germplasm is an optional peer: without it nobody reads this registry, and the entry stays unused.
 */
const GERMPLASM_SECTIONS: PageSectionEntry[] = [
  {
    id: 'brapi.phenotyping.germplasm-observations',
    order: 30,
    label: 'phenotyping.germplasmObservations.title',
    permission: PERMISSION_READ,
    component: 'brapi-phenotyping-germplasm-observations',
  },
];

export interface BrapiPhenotypingModuleOptions {
  /** How long a study's frame is remembered (default 60 s); tests set 0. */
  memoMs?: number;
}

/** The services of the module, for its routes and tests. */
export interface BrapiPhenotypingInternals {
  variables: VariablesService;
  results: ResultsService;
  distribution: DistributionService;
  traitSummary: TraitSummaryService;
  units: UnitService;
  germplasmObservations: GermplasmObservationsService;
  /** The sections of the variable page that `actor` sees. */
  variableSections: (actor: Actor) => Promise<SectionView[]>;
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

  return defineModule<
    BrapiPhenotypingInternals,
    'core.authz' | 'brapi.client' | 'brapi.core',
    'brapi.germplasm'
  >({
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

    registries: { [VARIABLE_SECTION_REGISTRY]: pageSectionSchema },

    contributes: {
      'ui.routes': PHENOTYPING_ROUTES,
      'ui.nav': PHENOTYPING_NAV,
      'ui.widget': PHENOTYPING_WIDGETS,
      // Every signed-in user sees all BrAPI data (CLAUDE.md, security rules); roles hide features, not data.
      'authz.defaultRole': [{ role: 'user', permissions: [PERMISSION_READ] }],
      [STUDY_SECTION_REGISTRY]: STUDY_SECTIONS,
      [GERMPLASM_SECTION_REGISTRY]: GERMPLASM_SECTIONS,
    },

    services: (ctx) => {
      const client = (): BrapiClient => ctx.deps['brapi.client'];
      const settings = async (): Promise<BrapiPhenotypingSettings> =>
        (await ctx.settings.get()) as BrapiPhenotypingSettings;
      authz = ctx.deps['core.authz'];
      const variableSections = ctx.registryEntries(VARIABLE_SECTION_REGISTRY);
      checkSections(VARIABLE_SECTION_REGISTRY, variableSections, ctx.permissions);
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
      const reads = {
        authz,
        explore,
        source: () => source,
        variables: () => variables.byId(),
        // brapi.germplasm is an optional peer: a profile without it is valid, and `isOn` refuses a module it lacks.
        germplasmOn: async () =>
          (await ctx.modules.states()).some(
            (view) => view.id === 'brapi.germplasm' && view.state === 'on',
          ),
        // The PUIs come from brapi.germplasm's public service, only while it is on (ADR-0009, sections 6 and 7).
        puis: async (): Promise<PuiLookup | null> => {
          const germplasm = ctx.deps['brapi.germplasm'];
          return germplasm && (await reads.germplasmOn()) ? (ids) => germplasm.puis.of(ids) : null;
        },
      };
      service = {
        variables,
        source,
        results: createResultsService(reads),
        distribution: createDistributionService(reads),
        traitSummary: createTraitSummaryService(reads),
        units: createUnitService({
          authz,
          client,
          explore,
          variables: reads.variables,
          germplasmOn: reads.germplasmOn,
          puis: reads.puis,
        }),
        germplasmObservations: createGermplasmObservationsService({
          authz,
          client,
          explore,
          variables: reads.variables,
          resultsLimit: async () => (await settings()).resultsLimit,
        }),
        variableSections: (actor) =>
          visibleSections(actor, {
            entries: variableSections,
            modules: ctx.modules,
            capabilities: ctx.capabilities,
            authz: ctx.deps['core.authz'],
          }),
      };
      return service;
    },

    routes: (r) => {
      registerRoutes(r, {
        variables: () => current().variables,
        results: () => current().results,
        distribution: () => current().distribution,
        traitSummary: () => current().traitSummary,
        units: () => current().units,
        germplasmObservations: () => current().germplasmObservations,
        variableSections: (actor) => current().variableSections(actor),
        explore: () => explore!(),
        allowed: (actor) => authz!.require(actor, PERMISSION_READ),
      });
    },
    ui: () => import('./ui/index.ts'),
  });
}

export default createBrapiPhenotypingModule();
