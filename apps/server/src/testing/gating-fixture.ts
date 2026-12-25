// Fixture modules for the tests of capability gating (DivPortal ADR-0003, section 8). They are in no
// profile and no image: the integration tests load them beside the core modules, and the E2E stack
// `gating` starts its API from `e2e-gating-server.ts`, which adds them.
//
// - `test.gating` requires `GET studies` and has `GET seasons` as an optional call. It has one route, one
//   page with a menu entry, one widget that needs no optional call and one that needs `GET seasons`.
// - `test.unmet` requires a call the static source of the E2E stack never offers, so the operator
//   page shows a module that is unavailable.
// - `test.capabilities` contributes the static capability source the tests change.
// - `test.study-section` (stack `brapi` only) adds a section to brapi.core's study page through the registry
//   `study.section` (DivPortal ADR-0005, section 5), with its own permission. It reuses a component brapi.core's
//   browser half serves, since a fixture has no browser half of its own.
// - `test.germplasm-section` (stack `brapi` only) adds a section to brapi.germplasm's germplasm page through the
//   registry `germplasm.section` (DivPortal ADR-0006, section 5), with its own permission and an optional call
//   (`GET germplasm/{germplasmDbId}/mcpd`). It reuses a component brapi.germplasm's browser half serves.
// - `test.variable-section` (stack `brapi` only) adds a section to brapi.phenotyping's variable page through the
//   registry `variable.section` (DivPortal ADR-0009, section 8), with its own permission and an optional call
//   (`GET variables/{observationVariableDbId}`). Its component is one no browser half serves: the shell draws its
//   heading and nothing below it, which is all the tests look for.
import { createRoute, z } from '@divportal/contracts';
import {
  createStaticCapabilitySource,
  defineModule,
  type BrapiCall,
  type ModuleManifest,
  type ModuleSource,
  type StaticCapabilitySource,
} from '@divportal/kernel';

export const STUDIES: BrapiCall = { service: 'studies', method: 'GET' };
export const SEASONS: BrapiCall = { service: 'seasons', method: 'GET' };
export const OBSERVATION_UNITS: BrapiCall = { service: 'observationunits', method: 'GET' };

export const GATING_ROUTE = '/test-gating/ping';
export const GATING_PAGE = '/test/gating';

const ping = createRoute({
  method: 'get',
  path: GATING_ROUTE,
  public: true,
  publicReason: 'A fixture route for the tests of capability gating; it holds no data.',
  responses: {
    200: {
      description: 'pong',
      content: { 'application/json': { schema: z.object({ pong: z.literal(true) }) } },
    },
  },
});

export const gatingModule: ModuleManifest = defineModule({
  id: 'test.gating',
  displayName: 'Gating fixture',
  version: '1.0.0',
  brapi: { requires: [STUDIES], optional: [SEASONS] },
  routes: (r) => {
    r.internal(ping, (c) => c.json({ pong: true as const }, 200));
  },
  contributes: {
    'ui.routes': [{ path: GATING_PAGE, public: true, publicReason: 'A fixture page.' }],
    'ui.nav': [
      {
        id: 'test.gating',
        label: 'test.gating.nav',
        path: GATING_PAGE,
        section: 'main',
        order: 500,
        public: true,
      },
    ],
    // Slot `test`, not `dashboard`: the dashboard of a journey must not get tiles the web app cannot draw.
    'ui.widget': [
      { id: 'test.gating.plain', slot: 'test', component: 'Plain', public: true },
      {
        id: 'test.gating.seasons',
        slot: 'test',
        component: 'Seasons',
        public: true,
        brapi: [SEASONS],
      },
    ],
  },
});

export const unmetModule: ModuleManifest = defineModule({
  id: 'test.unmet',
  displayName: 'Gating fixture (unmet)',
  version: '1.0.0',
  brapi: { requires: [OBSERVATION_UNITS] },
});

export const STUDY_SECTION_ID = 'test.study-section.fixture';

export const studySectionModule: ModuleManifest = defineModule({
  id: 'test.study-section',
  displayName: 'Study section fixture',
  version: '1.0.0',
  permissions: { 'test.study-section.read': { description: 'See the fixture section' } },
  contributes: {
    'authz.defaultRole': [{ role: 'user', permissions: ['test.study-section.read'] }],
    'study.section': [
      {
        id: STUDY_SECTION_ID,
        order: 30,
        label: 'test.studySection.label',
        permission: 'test.study-section.read',
        component: 'brapi-core-units',
      },
    ],
  },
});

/** The fixture section as a source; it needs brapi.core, which declares the registry. */
export const studySectionSource: ModuleSource = {
  manifest: studySectionModule,
  packageJson: {
    name: '@divportal/test-study-section',
    dependencies: {
      '@divportal/brapi-core': 'workspace:*',
      '@divportal/core-authz': 'workspace:*',
    },
  },
};

export const GERMPLASM_SECTION_ID = 'test.germplasm-section.fixture';
export const MCPD: BrapiCall = { service: 'germplasm/{germplasmDbId}/mcpd', method: 'GET' };

export const germplasmSectionModule: ModuleManifest = defineModule({
  id: 'test.germplasm-section',
  displayName: 'Germplasm section fixture',
  version: '1.0.0',
  permissions: { 'test.germplasm-section.read': { description: 'See the fixture section' } },
  brapi: { optional: [MCPD] },
  contributes: {
    'authz.defaultRole': [{ role: 'user', permissions: ['test.germplasm-section.read'] }],
    'germplasm.section': [
      {
        id: GERMPLASM_SECTION_ID,
        // After brapi.phenotyping's "Observations of this germplasm" (30).
        order: 40,
        label: 'test.germplasmSection.label',
        permission: 'test.germplasm-section.read',
        component: 'brapi-germplasm-studies',
        brapi: [MCPD],
      },
    ],
  },
});

/** The fixture section as a source; it needs brapi.germplasm, which declares the registry. */
export const germplasmSectionSource: ModuleSource = {
  manifest: germplasmSectionModule,
  packageJson: {
    name: '@divportal/test-germplasm-section',
    dependencies: {
      '@divportal/brapi-germplasm': 'workspace:*',
      '@divportal/core-authz': 'workspace:*',
    },
  },
};

export const VARIABLE_SECTION_ID = 'test.variable-section.fixture';
export const VARIABLE: BrapiCall = {
  service: 'variables/{observationVariableDbId}',
  method: 'GET',
};

export const variableSectionModule: ModuleManifest = defineModule({
  id: 'test.variable-section',
  displayName: 'Variable section fixture',
  version: '1.0.0',
  permissions: { 'test.variable-section.read': { description: 'See the fixture section' } },
  brapi: { optional: [VARIABLE] },
  contributes: {
    'authz.defaultRole': [{ role: 'user', permissions: ['test.variable-section.read'] }],
    'variable.section': [
      {
        id: VARIABLE_SECTION_ID,
        order: 10,
        label: 'test.variableSection.label',
        permission: 'test.variable-section.read',
        component: 'test-variable-section',
        brapi: [VARIABLE],
      },
    ],
  },
});

/** The fixture section as a source; it needs brapi.phenotyping, which declares the registry. */
export const variableSectionSource: ModuleSource = {
  manifest: variableSectionModule,
  packageJson: {
    name: '@divportal/test-variable-section',
    dependencies: {
      '@divportal/brapi-phenotyping': 'workspace:*',
      '@divportal/core-authz': 'workspace:*',
    },
  },
};

export function capabilitiesModule(source: StaticCapabilitySource): ModuleManifest {
  return defineModule({
    id: 'test.capabilities',
    displayName: 'Static capabilities (test)',
    version: '1.0.0',
    contributes: { 'kernel.capabilitySource': [{ read: () => source.read() }] },
  });
}

/** The three fixtures as sources of a profile; `source` starts by offering `GET studies` and `GET seasons`. */
export function gatingSources(source = createStaticCapabilitySource([STUDIES, SEASONS])): {
  source: StaticCapabilitySource;
  sources: ModuleSource[];
} {
  const pkg = (id: string, requires: string[] = []) => ({
    name: `@divportal/${id.replaceAll('.', '-')}`,
    dependencies: Object.fromEntries(requires.map((name) => [name, 'workspace:*'])),
  });
  return {
    source,
    sources: [
      { manifest: capabilitiesModule(source), packageJson: pkg('test.capabilities') },
      { manifest: gatingModule, packageJson: pkg('test.gating', ['@divportal/core-ui-shell']) },
      { manifest: unmetModule, packageJson: pkg('test.unmet') },
    ],
  };
}
