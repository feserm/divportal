// The internal routes of brapi.phenotyping (DivPortal ADR-0009, section 9). Thin: parse, call one service method, map
// the result. Every route needs `brapi.phenotyping.read`; the module gate answers 404 while a required BrAPI call is
// missing.
import type { SectionView } from '@divportal/contracts/sections';
import {
  createRoute,
  Invalid,
  pageMetadataSchema,
  paginate,
  paginationQuery,
  problemSchema,
  z,
  type AppEnv,
  type RouteHandler,
} from '@divportal/contracts';
import {
  catalogueQuerySchema,
  facetParameter,
  facetSelection,
  facetViewSchema,
  toListQuery,
} from '@divportal/contracts/catalogue';
import type { ExploreService } from '@divportal/brapi-core/public';
import { asProblem } from '@divportal/brapi-client/public';
import type { RouteRegistrar } from '@divportal/kernel';
import { AGGREGATIONS } from './service/aggregate.ts';
import { PERMISSION_READ } from './service/calls.ts';
import { type DistributionService } from './service/distribution.ts';
import {
  GERMPLASM_TOO_LARGE,
  type GermplasmObservationsService,
} from './service/germplasm-observations.ts';
import { MAX_SELECTION } from './service/puis.ts';
import { type TraitSummaryService } from './service/trait-summary.ts';
import { type UnitService } from './service/unit.ts';
import { RESULT_FACETS, type ResultsService, type ViewFilters } from './service/results.ts';
import { MAX_STUDIES, RESULTS_TOO_LARGE } from './service/source.ts';
import { DATA_TYPES } from './service/values.ts';
import { VARIABLE_FACETS, VARIABLE_SORTS, type VariablesService } from './service/variables.ts';

const DEFAULT_PAGE_SIZE = 25;
/** The most variables `cols` names. */
export const MAX_COLUMNS = 100;

const text = z.string().nullable();
/** A DbId in the path: what BrAPI servers use, never a path of its own. */
const dbId = (name: string) =>
  z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^/\\]+$/)
    .describe(`The ${name}, as the BrAPI server writes it.`);

const failures = {
  502: {
    description:
      'The BrAPI server cannot be reached, answered wrongly or too late (problem `brapi-unavailable`).',
  },
  503: {
    description:
      'The BrAPI server is busy; `Retry-After` says when to try again (problem `brapi-busy`).',
  },
};

// ---- Variables ----

const categorySchema = z.object({ value: z.string(), label: text });
const linkedSchema = z
  .object({
    text: z.string(),
    href: text.describe('A link only for `http(s)` addresses and DOIs.'),
  })
  .nullable();
const ontologySchema = z
  .object({
    ontologyName: text,
    version: text,
    links: z.array(z.object({ text: z.string(), href: text, type: text })),
  })
  .nullable();

const variableSummarySchema = z
  .object({
    observationVariableDbId: z.string(),
    observationVariableName: z.string(),
    traitName: text,
    traitClass: text,
    methodName: text,
    scaleName: text,
    dataType: z.enum(DATA_TYPES),
    units: text,
    decimalPlaces: z.int().nullable(),
    categories: z.array(categorySchema),
    commonCropName: text,
    synonyms: z.array(z.string()),
  })
  .openapi('PhenotypingVariable');

const variableDetailSchema = variableSummarySchema
  .extend({
    observationVariablePUI: linkedSchema,
    growthStage: text,
    contextOfUse: z.array(z.string()),
    institution: text,
    scientist: text,
    status: text,
    documentation: linkedSchema,
    ontology: ontologySchema,
    trait: z.object({
      description: text,
      entity: text,
      attribute: text,
      mainAbbreviation: text,
      alternativeAbbreviations: z.array(z.string()),
      pui: linkedSchema,
      ontology: ontologySchema,
    }),
    method: z.object({
      methodClass: text,
      description: text,
      formula: text,
      bibliographicalReference: text,
      pui: linkedSchema,
      ontology: ontologySchema,
    }),
    scale: z.object({
      pui: linkedSchema,
      minimumValue: text,
      maximumValue: text,
      ontology: ontologySchema,
    }),
    sections: z
      .array(z.object({ id: z.string(), label: z.string(), component: z.string() }))
      .describe('The sections of the registry `variable.section` the caller sees, in order.'),
  })
  .openapi('PhenotypingVariableDetail');

export const variablesRoute = createRoute({
  method: 'get',
  path: '/variables',
  permission: PERMISSION_READ,
  request: { query: catalogueQuerySchema(VARIABLE_FACETS, VARIABLE_SORTS, DEFAULT_PAGE_SIZE) },
  responses: {
    200: {
      description: 'One page of the observation variables, with the facets counted.',
      content: {
        'application/json': {
          schema: z
            .object({
              metadata: pageMetadataSchema,
              result: z.array(variableSummarySchema),
              facets: z.array(facetViewSchema),
            })
            .openapi('PhenotypingVariables'),
        },
      },
    },
    409: {
      description:
        'More variables than the setting `variableLimit` (problem `brapi-list-too-large`).',
    },
    ...failures,
  },
});

export const variableRoute = createRoute({
  method: 'get',
  path: '/variables/{observationVariableDbId}',
  permission: PERMISSION_READ,
  request: { params: z.object({ observationVariableDbId: dbId('variable') }) },
  responses: {
    200: {
      description: 'One variable with its trait, method, scale and ontology references.',
      content: { 'application/json': { schema: variableDetailSchema } },
    },
    404: { description: 'The BrAPI server has no such variable.' },
    ...failures,
  },
});

// ---- Trial results ----

const studyChoiceSchema = z.object({
  studyDbId: z.string(),
  studyName: text,
  locationName: text,
});

export const resultTrialsRoute = createRoute({
  method: 'get',
  path: '/results/trials',
  permission: PERMISSION_READ,
  responses: {
    200: {
      description: 'Every trial with its studies, the entry to the trial results.',
      content: {
        'application/json': {
          schema: z
            .object({
              result: z.array(
                z.object({
                  trialDbId: z.string(),
                  trialName: text,
                  programName: text,
                  startDate: text,
                  endDate: text,
                  studies: z.array(studyChoiceSchema),
                }),
              ),
            })
            .openapi('PhenotypingTrials'),
        },
      },
    },
    409: {
      description: 'More trials or studies than brapi.core lists (problem `brapi-list-too-large`).',
    },
    ...failures,
  },
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The filters the table and a variable's distribution share. */
const viewFilters = {
  'f.study': z
    .union([z.string().max(200), z.array(z.string().max(200)).max(MAX_STUDIES + 1)])
    .optional()
    .describe(`The studies of the trial to read (at most ${MAX_STUDIES}); all by default.`),
  ...Object.fromEntries(RESULT_FACETS.map((facet) => [`f.${facet}`, facetParameter])),
  level: z
    .string()
    .max(200)
    .optional()
    .describe(
      'One observation level (`levelName`); default the level with the most units; `-` for units without one.',
    ),
  agg: z
    .enum(AGGREGATIONS)
    .default('last')
    .describe('One value per unit and variable from its time series.'),
  at: z
    .string()
    .regex(DAY)
    .optional()
    .describe('With `agg=at`: the latest value on or before this day (UTC), `YYYY-MM-DD`.'),
};

const resultsQuery = paginationQuery({
  defaultPageSize: DEFAULT_PAGE_SIZE,
  maxPageSize: 100,
}).extend({
  ...viewFilters,
  rows: z.enum(['units', 'germplasm']).default('units'),
  cols: z
    .union([z.string().max(200), z.array(z.string().max(200)).max(MAX_COLUMNS)])
    .optional()
    .describe('The variables shown as columns; default the first 12 by name.'),
  sort: z
    .string()
    .max(210)
    .regex(/^(name|germplasm|study|v\..+)$/)
    .default('name')
    .describe('`name`, `germplasm`, `study`, or `v.<observationVariableDbId>`.'),
  dir: z.enum(['asc', 'desc']).default('asc'),
  keys: z
    .enum(['all'])
    .optional()
    .describe(
      `\`all\`: answer the germplasm of every matching row too (\`keys\`, at most ${MAX_SELECTION}), for "select all".`,
    ),
});

const selectionKeySchema = z.object({
  germplasmDbId: z.string(),
  germplasmName: text,
  germplasmPUI: text
    .optional()
    .describe('`null`: the germplasm has none; absent: it could not be asked.'),
});

const cellSchema = z
  .object({
    value: z.string(),
    number: z.number().nullable(),
    points: z
      .int()
      .min(0)
      .describe('How many observations (or units, for germplasm rows) the cell comes from.'),
    several: z.boolean().describe('Several values at the chosen moment (or differing units).'),
  })
  .nullable();

const resultsAnswer = z
  .object({
    metadata: pageMetadataSchema,
    trial: z.object({ trialDbId: z.string(), trialName: text }),
    studies: z.array(studyChoiceSchema.extend({ chosen: z.boolean() })),
    levels: z.array(z.object({ levelName: z.string(), units: z.int().min(0) })),
    level: text,
    relationshipLevels: z.array(z.string()),
    variables: z.array(
      z.object({
        observationVariableDbId: z.string(),
        observationVariableName: z.string(),
        dataType: z.enum(DATA_TYPES),
      }),
    ),
    columns: z.array(
      z.object({
        observationVariableDbId: z.string(),
        observationVariableName: z.string(),
        dataType: z.enum(DATA_TYPES),
        units: text,
        fellBack: z.boolean().describe('`agg` does not fit the type, and `last` was used.'),
      }),
    ),
    result: z.array(
      z.object({
        key: z.string(),
        name: text,
        germplasmDbId: text,
        germplasmName: text,
        germplasmPUI: text.optional(),
        studyDbIds: z.array(z.string()),
        levels: z.record(z.string(), text),
        units: z.int().min(0),
        cells: z.record(z.string(), cellSchema),
      }),
    ),
    facets: z.array(facetViewSchema),
    days: z.array(z.string()),
    observations: z.int().min(0),
    germplasmPages: z.boolean().describe('Whether germplasm names may link to their pages.'),
    keys: z
      .object({ items: z.array(selectionKeySchema), total: z.int().min(0) })
      .optional()
      .describe('With `keys=all`: the germplasm of every matching row, and how many there are.'),
  })
  .openapi('PhenotypingResults');

export const resultsRoute = createRoute({
  method: 'get',
  path: '/trials/{trialDbId}/results',
  permission: PERMISSION_READ,
  request: { params: z.object({ trialDbId: dbId('trial') }), query: resultsQuery },
  responses: {
    200: {
      description: 'One page of the units (or germplasm) of the trial × its variables.',
      content: { 'application/json': { schema: resultsAnswer } },
    },
    404: { description: 'The BrAPI server has no such trial.' },
    409: {
      description: `The chosen studies have more results than one view reads (problem \`${RESULTS_TOO_LARGE}\`, with \`studies\`: each study's units, observations and calls, and \`limits\`).`,
      content: {
        'application/problem+json': {
          schema: problemSchema.extend({
            studies: z.array(
              z.object({
                studyDbId: z.string(),
                units: z.int(),
                observations: z.int(),
                calls: z.int(),
              }),
            ),
            limits: z.object({ calls: z.int(), observations: z.int() }),
          }),
        },
      },
    },
    ...failures,
  },
});

const distributionQuery = z.object({
  ...viewFilters,
  by: z.enum(['study', 'location']).default('study').describe('A box per study or per location.'),
  n: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe('The top and bottom n accessions.'),
});

const summarySchema = z
  .object({
    n: z.int().min(0),
    missing: z.int().min(0),
    notNumeric: z.int().min(0),
    mean: z.number().nullable(),
    sd: z.number().nullable(),
    min: z.number().nullable(),
    q1: z.number().nullable(),
    median: z.number().nullable(),
    q3: z.number().nullable(),
    max: z.number().nullable(),
  })
  .nullable();

const extremeSchema = z.object({
  germplasmDbId: text,
  germplasmName: text,
  germplasmPUI: text.optional(),
  mean: z.number(),
  rank: z.int().min(1),
  units: z.int().min(0),
  studies: z.int().min(0),
});

const distributionAnswer = z
  .object({
    trial: z.object({ trialDbId: z.string(), trialName: text }),
    variable: z.object({
      observationVariableDbId: z.string(),
      observationVariableName: z.string(),
      dataType: z.enum(DATA_TYPES),
      units: text,
      decimalPlaces: z.int().nullable(),
    }),
    level: text,
    germplasmPages: z.boolean().describe('Whether germplasm names may link to their pages.'),
    unitCount: z.int().min(0),
    summary: summarySchema,
    groups: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
        summary: summarySchema,
        box: z
          .object({
            n: z.int().min(0),
            low: z.number(),
            q1: z.number(),
            median: z.number(),
            q3: z.number(),
            high: z.number(),
            outliers: z.array(
              z.object({
                value: z.number(),
                label: z.object({ observationUnitDbId: z.string(), unit: text, germplasm: text }),
              }),
            ),
          })
          .nullable(),
      }),
    ),
    histogram: z.array(
      z.object({
        from: z.number(),
        to: z.number(),
        count: z.int().min(0),
        highlighted: z.boolean(),
      }),
    ),
    extremes: z
      .object({
        n: z.int(),
        top: z.array(extremeSchema),
        bottom: z.array(extremeSchema),
        withoutValue: z
          .int()
          .min(0)
          .describe('Germplasm without a number, left out of the ranking.'),
      })
      .nullable(),
    categories: z
      .array(
        z.object({ value: z.string(), label: text, count: z.int().min(0), inScale: z.boolean() }),
      )
      .nullable(),
    dates: z.object({ first: z.string(), median: z.string(), last: z.string() }).nullable(),
    overTime: z
      .object({
        days: z.array(z.string()),
        lines: z.array(
          z.object({
            key: z.string(),
            label: z.string(),
            kind: z.enum(['group', 'germplasm']),
            values: z.array(z.number().nullable()),
          }),
        ),
      })
      .nullable(),
  })
  .openapi('PhenotypingDistribution');

export const distributionRoute = createRoute({
  method: 'get',
  path: '/trials/{trialDbId}/results/variables/{observationVariableDbId}',
  permission: PERMISSION_READ,
  request: {
    params: z.object({ trialDbId: dbId('trial'), observationVariableDbId: dbId('variable') }),
    query: distributionQuery,
  },
  responses: {
    200: {
      description:
        "One variable's distribution in the trial's filtered units: statistics, histogram, boxes per study or location, the extreme accessions and the variable over time.",
      content: { 'application/json': { schema: distributionAnswer } },
    },
    404: { description: 'The BrAPI server has no such trial.' },
    409: {
      description: `The chosen studies have more results than one view reads (problem \`${RESULTS_TOO_LARGE}\`).`,
    },
    ...failures,
  },
});

// ---- One observation unit ----

const levelSchema = z.object({
  levelName: z.string(),
  levelCode: text,
  levelOrder: z.number().nullable(),
  observationUnitDbId: text,
  own: z.boolean(),
});

export const unitRoute = createRoute({
  method: 'get',
  path: '/observationunits/{observationUnitDbId}',
  permission: PERMISSION_READ,
  request: { params: z.object({ observationUnitDbId: dbId('observation unit') }) },
  responses: {
    200: {
      description:
        'One observation unit: its study, trial and location, germplasm (with the PUI while brapi.germplasm is on), position, level relationships and observations per variable.',
      content: {
        'application/json': {
          schema: z
            .object({
              observationUnitDbId: z.string(),
              observationUnitName: text,
              observationUnitPUI: text,
              study: z.object({ studyDbId: z.string(), studyName: text }).nullable(),
              trial: z.object({ trialDbId: z.string(), trialName: text }).nullable(),
              location: z.object({ locationDbId: text, locationName: text }).nullable(),
              germplasm: z
                .object({
                  germplasmDbId: z.string(),
                  germplasmName: text,
                  germplasmPUI: text.optional(),
                })
                .nullable(),
              germplasmPages: z.boolean(),
              seedLot: text,
              treatments: z.array(z.object({ factor: text, modality: text })),
              position: z.object({
                x: text,
                xType: text,
                y: text,
                yType: text,
                entryType: text,
                point: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
              }),
              levels: z.array(levelSchema),
              variables: z.array(
                z.object({
                  observationVariableDbId: z.string(),
                  observationVariableName: z.string(),
                  dataType: z.enum(DATA_TYPES),
                  units: text,
                  decimalPlaces: z.number().nullable(),
                  observations: z.array(
                    z.object({
                      observationDbId: z.string(),
                      observationTimeStamp: text,
                      time: z.number().nullable(),
                      value: z.string(),
                      season: text,
                      collector: text,
                    }),
                  ),
                }),
              ),
            })
            .openapi('PhenotypingObservationUnit'),
        },
      },
    },
    404: { description: 'The BrAPI server has no such observation unit.' },
    ...failures,
  },
});

export const traitSummaryRoute = createRoute({
  method: 'get',
  path: '/studies/{studyDbId}/trait-summary',
  permission: PERMISSION_READ,
  request: { params: z.object({ studyDbId: dbId('study') }) },
  responses: {
    200: {
      description:
        'Per variable observed in the study: the units with a value and, for a numerical one, its statistics (the latest value of each unit).',
      content: {
        'application/json': {
          schema: z
            .object({
              studyDbId: z.string(),
              trialDbId: text,
              variables: z.array(
                z.object({
                  observationVariableDbId: z.string(),
                  observationVariableName: z.string(),
                  dataType: z.enum(DATA_TYPES),
                  units: text,
                  observed: z.int().min(0),
                  summary: summarySchema,
                }),
              ),
            })
            .openapi('PhenotypingTraitSummary'),
        },
      },
    },
    404: { description: 'The BrAPI server has no such study.' },
    409: {
      description: `The study has more results than one view reads (problem \`${RESULTS_TOO_LARGE}\`).`,
    },
    ...failures,
  },
});

export const germplasmObservationsRoute = createRoute({
  method: 'get',
  path: '/germplasm/{germplasmDbId}/observations',
  permission: PERMISSION_READ,
  request: { params: z.object({ germplasmDbId: dbId('germplasm') }) },
  responses: {
    200: {
      description:
        "Per study, level and variable: the germplasm's units with a value, their days, and for a numerical variable the mean, min and max of the latest value per unit and the mean per day.",
      content: {
        'application/json': {
          schema: z
            .object({
              germplasmDbId: z.string(),
              observations: z.int().min(0),
              rows: z.array(
                z.object({
                  studyDbId: z.string(),
                  studyName: text,
                  trialDbId: text,
                  levelName: text,
                  observationVariableDbId: z.string(),
                  observationVariableName: z.string(),
                  dataType: z.enum(DATA_TYPES),
                  units: text,
                  decimalPlaces: z.int().min(0).nullable(),
                  observed: z.int().min(0),
                  days: z.int().min(0),
                  mean: z.number().nullable(),
                  min: z.number().nullable(),
                  max: z.number().nullable(),
                  perDay: z.array(
                    z.object({ day: z.string(), mean: z.number(), units: z.int().min(1) }),
                  ),
                }),
              ),
            })
            .openapi('PhenotypingGermplasmObservations'),
        },
      },
    },
    409: {
      description: `The germplasm has more observations than one view reads (problem \`${GERMPLASM_TOO_LARGE}\`).`,
    },
    ...failures,
  },
});

const many = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/** The shared filters of a parsed query; more than 20 studies is a 422 before anything is read. */
function filtersOf(
  query: {
    'f.study'?: string | string[] | undefined;
    level?: string | undefined;
    agg: ViewFilters['agg'];
    at?: string | undefined;
  } & Readonly<Record<string, unknown>>,
): ViewFilters {
  const studies = many(query['f.study']);
  if (studies.length > MAX_STUDIES)
    throw new Invalid('The request is not valid.', [
      { in: 'query', path: 'f.study', message: `at most ${MAX_STUDIES} studies` },
    ]);
  return {
    studies,
    facets: facetSelection(query, RESULT_FACETS),
    level: query.level,
    agg: query.agg,
    at: query.at,
  };
}

export function registerRoutes(
  r: RouteRegistrar,
  services: {
    variables: () => VariablesService;
    results: () => ResultsService;
    distribution: () => DistributionService;
    traitSummary: () => TraitSummaryService;
    units: () => UnitService;
    germplasmObservations: () => GermplasmObservationsService;
    variableSections: (actor: AppEnv['Variables']['actor']) => Promise<SectionView[]>;
    explore: () => ExploreService;
    allowed: (actor: AppEnv['Variables']['actor']) => Promise<void>;
  },
) {
  r.internal(variablesRoute, (async (c) => {
    const query = toListQuery(c.req.valid('query'), VARIABLE_FACETS);
    const result = await services.variables().list(c.get('actor'), query);
    return c.json({ ...paginate(query, result.total, result.rows), facets: result.facets }, 200);
  }) satisfies RouteHandler<typeof variablesRoute, AppEnv>);

  r.internal(variableRoute, (async (c) => {
    const { observationVariableDbId } = c.req.valid('param');
    const actor = c.get('actor');
    const variable = await services.variables().one(actor, observationVariableDbId);
    return c.json({ ...variable, sections: await services.variableSections(actor) }, 200);
  }) satisfies RouteHandler<typeof variableRoute, AppEnv>);

  r.internal(resultTrialsRoute, (async (c) => {
    await services.allowed(c.get('actor'));
    const trials = await asProblem(() => services.explore().trials());
    return c.json(
      {
        result: trials.map((trial) => ({
          trialDbId: trial.trialDbId,
          trialName: trial.trialName,
          programName: trial.programName,
          startDate: trial.startDate,
          endDate: trial.endDate,
          studies: trial.studies.map((study) => ({
            studyDbId: study.studyDbId,
            studyName: study.studyName,
            locationName: study.locationName,
          })),
        })),
      },
      200,
    );
  }) satisfies RouteHandler<typeof resultTrialsRoute, AppEnv>);

  r.internal(resultsRoute, (async (c) => {
    const { trialDbId } = c.req.valid('param');
    const query = c.req.valid('query');
    const view = await services.results().view(c.get('actor'), trialDbId, {
      ...filtersOf(query),
      rows: query.rows,
      cols: many(query.cols),
      sort: query.sort,
      dir: query.dir,
      page: query.page,
      pageSize: query.pageSize,
      ...(query.keys ? { keys: query.keys } : {}),
    });
    const { rows, total, ...rest } = view;
    return c.json({ ...paginate(query, total, rows), ...rest }, 200);
  }) satisfies RouteHandler<typeof resultsRoute, AppEnv>);

  r.internal(distributionRoute, (async (c) => {
    const { trialDbId, observationVariableDbId } = c.req.valid('param');
    const query = c.req.valid('query');
    return c.json(
      await services.distribution().of(c.get('actor'), trialDbId, observationVariableDbId, {
        ...filtersOf(query),
        by: query.by,
        n: query.n,
      }),
      200,
    );
  }) satisfies RouteHandler<typeof distributionRoute, AppEnv>);

  r.internal(unitRoute, (async (c) => {
    const { observationUnitDbId } = c.req.valid('param');
    return c.json(await services.units().one(c.get('actor'), observationUnitDbId), 200);
  }) satisfies RouteHandler<typeof unitRoute, AppEnv>);

  r.internal(germplasmObservationsRoute, (async (c) => {
    const { germplasmDbId } = c.req.valid('param');
    return c.json(await services.germplasmObservations().of(c.get('actor'), germplasmDbId), 200);
  }) satisfies RouteHandler<typeof germplasmObservationsRoute, AppEnv>);

  r.internal(traitSummaryRoute, (async (c) => {
    const { studyDbId } = c.req.valid('param');
    return c.json(await services.traitSummary().of(c.get('actor'), studyDbId), 200);
  }) satisfies RouteHandler<typeof traitSummaryRoute, AppEnv>);
}
