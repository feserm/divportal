// The internal routes of brapi.phenotyping (DivPortal ADR-0009, section 9). Thin: parse, call one service method, map
// the result. Every route needs `brapi.phenotyping.read`; the module gate answers 404 while a required BrAPI call is
// missing.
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
import { RESULT_FACETS, type ResultsService } from './service/results.ts';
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

const resultsQuery = paginationQuery({
  defaultPageSize: DEFAULT_PAGE_SIZE,
  maxPageSize: 100,
}).extend({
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
  rows: z.enum(['units', 'germplasm']).default('units'),
  agg: z
    .enum(AGGREGATIONS)
    .default('last')
    .describe('One value per unit and variable from its time series.'),
  at: z
    .string()
    .regex(DAY)
    .optional()
    .describe('With `agg=at`: the latest value on or before this day (UTC), `YYYY-MM-DD`.'),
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
        studyDbIds: z.array(z.string()),
        levels: z.record(z.string(), text),
        units: z.int().min(0),
        cells: z.record(z.string(), cellSchema),
      }),
    ),
    facets: z.array(facetViewSchema),
    days: z.array(z.string()),
    observations: z.int().min(0),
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

const many = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

export function registerRoutes(
  r: RouteRegistrar,
  services: {
    variables: () => VariablesService;
    results: () => ResultsService;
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
    return c.json(await services.variables().one(c.get('actor'), observationVariableDbId), 200);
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
    const studies = many(query['f.study']);
    if (studies.length > MAX_STUDIES)
      throw new Invalid('The request is not valid.', [
        { in: 'query', path: 'f.study', message: `at most ${MAX_STUDIES} studies` },
      ]);
    const view = await services.results().view(c.get('actor'), trialDbId, {
      studies,
      facets: facetSelection(query, RESULT_FACETS),
      level: query.level,
      rows: query.rows,
      agg: query.agg,
      at: query.at,
      cols: many(query.cols),
      sort: query.sort,
      dir: query.dir,
      page: query.page,
      pageSize: query.pageSize,
    });
    const { rows, total, ...rest } = view;
    return c.json({ ...paginate(query, total, rows), ...rest }, 200);
  }) satisfies RouteHandler<typeof resultsRoute, AppEnv>);
}
