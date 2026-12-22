// The internal routes of brapi.core (DivPortal ADR-0005, section 8): the four lists. Thin: parse, call one service
// method, map the result field by field. Every route needs `brapi.core.read`; the module gate answers 404 while a
// required BrAPI call is missing.
import {
  createRoute,
  Invalid,
  pageMetadataSchema,
  paginate,
  paginationQuery,
  z,
  type AppEnv,
  type RouteHandler,
} from '@divportal/contracts';
import type { RouteRegistrar } from '@divportal/kernel';
import { decodeValue, type ListQuery, type ListResult } from './service/catalogue.ts';
import { PERMISSION_READ, type ListsService } from './service/lists.ts';
import {
  LOCATION_FACETS,
  LOCATION_SORTS,
  PROGRAM_FACETS,
  PROGRAM_SORTS,
  STUDY_FACETS,
  STUDY_SORTS,
  TRIAL_FACETS,
  TRIAL_SORTS,
} from './service/rows.ts';

export const DEFAULT_PAGE_SIZE = 25;
const MAX_FACET_VALUES = 50;

/** One `f.<facet>` parameter: once or repeated (`f.location=a&f.location=b`). */
const facetParameter = z
  .union([z.string().max(150), z.array(z.string().max(150)).max(MAX_FACET_VALUES)])
  .optional()
  .describe('Values of this facet (repeat the parameter for several); any of them matches.');

function listQuerySchema(facets: readonly string[], sorts: readonly [string, ...string[]]) {
  return paginationQuery({ defaultPageSize: DEFAULT_PAGE_SIZE, maxPageSize: 100 }).extend({
    q: z.string().trim().max(100).optional().describe('Free text over the names of the list.'),
    sort: z
      .enum(sorts)
      .default(sorts[0] as never)
      .describe('The column to sort by.'),
    dir: z.enum(['asc', 'desc']).default('asc'),
    ...Object.fromEntries(facets.map((facet) => [`f.${facet}`, facetParameter])),
  });
}

type ParsedQuery = {
  page: number;
  pageSize: number;
  q?: string;
  sort: string;
  dir: 'asc' | 'desc';
} & Record<string, unknown>;

/** The query as the service takes it; a facet value that is not one the list could have offered is a 422. */
function toListQuery(parsed: ParsedQuery, facets: readonly string[]): ListQuery {
  const selected: Record<string, string[]> = {};
  for (const facet of facets) {
    const given = parsed[`f.${facet}`] as string | string[] | undefined;
    if (given === undefined) continue;
    const values = Array.isArray(given) ? given : [given];
    selected[facet] = values.map((value, index) => {
      const raw = decodeValue(value);
      if (raw === undefined)
        throw new Invalid('The request is not valid.', [
          { in: 'query', path: `f.${facet}.${index}`, message: 'is not a value of this facet' },
        ]);
      return raw;
    });
  }
  return {
    q: parsed.q || undefined,
    facets: selected,
    sort: parsed.sort,
    dir: parsed.dir,
    page: parsed.page,
    pageSize: parsed.pageSize,
  };
}

const facetSchema = z.object({
  id: z.string(),
  options: z.array(
    z.object({
      value: z.string().describe('As it goes into `f.<facet>`.'),
      label: z.string(),
      count: z.int().min(0),
    }),
  ),
});

const text = z.string().nullable();

const programSchema = z
  .object({
    programDbId: z.string(),
    programName: text,
    abbreviation: text,
    commonCropName: text,
    programType: text,
  })
  .openapi('ExploreProgram');

const trialSchema = z
  .object({
    trialDbId: z.string(),
    trialName: text,
    programDbId: text,
    programName: text,
    commonCropName: text,
    startDate: text,
    endDate: text,
    studyCount: z.int().min(0),
  })
  .openapi('ExploreTrial');

const studySchema = z
  .object({
    studyDbId: z.string(),
    studyName: text,
    studyCode: text,
    studyType: text,
    trialDbId: text,
    trialName: text,
    programDbId: text,
    programName: text,
    locationDbId: text,
    locationName: text,
    seasons: z.array(z.object({ seasonDbId: z.string(), label: z.string() })),
    startDate: text,
    endDate: text,
    commonCropName: text,
  })
  .openapi('ExploreStudy');

const locationSchema = z
  .object({
    locationDbId: z.string(),
    locationName: text,
    abbreviation: text,
    countryCode: text,
    countryName: text,
    locationType: text,
    instituteName: text,
    coordinates: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
    studyCount: z.int().min(0),
  })
  .openapi('ExploreLocation');

function answerSchema<Row extends z.ZodType>(row: Row, name: string, extra: z.ZodRawShape = {}) {
  return z
    .object({
      metadata: pageMetadataSchema,
      result: z.array(row),
      facets: z.array(facetSchema),
      ...extra,
    })
    .openapi(name);
}

const failures = {
  409: {
    description:
      'The list has more rows than the setting `catalogueLimit` (problem `brapi-list-too-large`).',
  },
  502: {
    description:
      'The BrAPI server cannot be reached or answered wrongly (problem `brapi-unavailable`).',
  },
  503: {
    description:
      'The BrAPI server is busy; `Retry-After` says when to try again (problem `brapi-busy`).',
  },
};

function listRoute<Row extends z.ZodType>(
  path: string,
  query: ReturnType<typeof listQuerySchema>,
  answer: Row,
  description: string,
) {
  return createRoute({
    method: 'get',
    path,
    permission: PERMISSION_READ,
    request: { query },
    responses: {
      200: { description, content: { 'application/json': { schema: answer } } },
      ...failures,
    },
  });
}

export const programsRoute = listRoute(
  '/programs',
  listQuerySchema(PROGRAM_FACETS, PROGRAM_SORTS),
  answerSchema(programSchema, 'ExplorePrograms'),
  'One page of the programs of the BrAPI server, with the facets counted.',
);
export const trialsRoute = listRoute(
  '/trials',
  listQuerySchema(TRIAL_FACETS, TRIAL_SORTS),
  answerSchema(trialSchema, 'ExploreTrials'),
  'One page of the trials, with the facets counted.',
);
export const studiesRoute = listRoute(
  '/studies',
  listQuerySchema(STUDY_FACETS, STUDY_SORTS),
  answerSchema(studySchema, 'ExploreStudies', {
    seasons: z
      .boolean()
      .describe('Whether the list has a season facet (the server offers `GET seasons`).'),
  }),
  'One page of the studies, with the facets counted.',
);
export const locationsRoute = listRoute(
  '/locations',
  listQuerySchema(LOCATION_FACETS, LOCATION_SORTS),
  answerSchema(locationSchema, 'ExploreLocations', {
    map: z
      .object({
        points: z.array(
          z.object({
            locationDbId: z.string(),
            name: z.string(),
            latitude: z.number(),
            longitude: z.number(),
          }),
        ),
        withoutCoordinates: z.int().min(0),
      })
      .describe('Every matching location with coordinates (all pages), and how many have none.'),
  }),
  'One page of the locations, with the facets counted, and the points of the map.',
);

/** The envelope of a list, with its facets. Rows are already field by field (`service/rows.ts`). */
const answer = <Row>(query: ListQuery, result: ListResult<Row>) => ({
  ...paginate(query, result.total, result.rows),
  facets: result.facets,
});

export function registerExploreRoutes(r: RouteRegistrar, lists: () => ListsService) {
  r.internal(programsRoute, (async (c) => {
    const query = toListQuery(c.req.valid('query'), PROGRAM_FACETS);
    return c.json(answer(query, await lists().programs(c.get('actor'), query)), 200);
  }) satisfies RouteHandler<typeof programsRoute, AppEnv>);

  r.internal(trialsRoute, (async (c) => {
    const query = toListQuery(c.req.valid('query'), TRIAL_FACETS);
    return c.json(answer(query, await lists().trials(c.get('actor'), query)), 200);
  }) satisfies RouteHandler<typeof trialsRoute, AppEnv>);

  r.internal(studiesRoute, (async (c) => {
    const query = toListQuery(c.req.valid('query'), STUDY_FACETS);
    const result = await lists().studies(c.get('actor'), query);
    return c.json({ ...answer(query, result), seasons: result.seasons }, 200);
  }) satisfies RouteHandler<typeof studiesRoute, AppEnv>);

  r.internal(locationsRoute, (async (c) => {
    const query = toListQuery(c.req.valid('query'), LOCATION_FACETS);
    const result = await lists().locations(c.get('actor'), query);
    return c.json({ ...answer(query, result), map: result.map }, 200);
  }) satisfies RouteHandler<typeof locationsRoute, AppEnv>);
}
