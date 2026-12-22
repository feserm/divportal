// The internal routes of the germplasm search (DivPortal ADR-0006, section 8). Thin: parse, call one service method,
// map the result. Every route needs `brapi.germplasm.read`; the module gate answers 404 while `GET germplasm` is
// missing.
import {
  createRoute,
  Invalid,
  paginationQuery,
  z,
  type AppEnv,
  type RouteHandler,
} from '@divportal/contracts';
import type { RouteRegistrar } from '@divportal/kernel';
import { LOOKUP_LIMIT, PERMISSION_READ, type SearchService } from './service/search.ts';

export const DEFAULT_PAGE_SIZE = 25;
/** The most values the list field takes, one per line. */
export const MAX_LIST_VALUES = 100;
const MAX_VALUE = 200;

const value = (description: string) =>
  z.string().trim().max(MAX_VALUE).optional().describe(description);

const searchQuery = paginationQuery({
  defaultPageSize: DEFAULT_PAGE_SIZE,
  maxPageSize: 100,
  maxPage: 10_000,
}).extend({
  q: value('One name, accession number or PUI, matched exactly (case and spaces count).'),
  list: z
    .string()
    .max(MAX_LIST_VALUES * (MAX_VALUE + 2))
    .optional()
    .describe(
      `Names, accession numbers or PUIs, one per line, at most ${MAX_LIST_VALUES}; each matched exactly. Several need \`POST search/germplasm\` on the BrAPI server.`,
    ),
  genus: value('The genus, exactly as the server writes it.'),
  species: value('The species, exactly as the server writes it.'),
  crop: value('The crop (`commonCropName`), exactly as the server writes it.'),
});

const text = z.string().nullable();

const rowSchema = z
  .object({
    germplasmDbId: z.string(),
    germplasmName: text,
    accessionNumber: text,
    germplasmPUI: text,
    scientificName: text,
    commonCropName: text,
    countryOfOriginCode: text,
    instituteCode: text,
  })
  .openapi('GermplasmRow');

const searchAnswer = z
  .object({
    mode: z
      .enum(['lookup', 'browse'])
      .describe('`lookup` for names, accession numbers or PUIs; `browse` otherwise.'),
    result: z.array(rowSchema),
    page: z.int().min(0),
    pageSize: z.int().min(1),
    total: z.int().min(0).nullable().describe('All matches; `null` when the server does not say.'),
    hasMore: z.boolean().describe('Whether a page follows this one.'),
    truncated: z
      .boolean()
      .describe(`A lookup matched more than ${LOOKUP_LIMIT} germplasm; refine the search.`),
    multiValue: z
      .boolean()
      .describe('Whether the server can search several values per field (the list field).'),
  })
  .openapi('GermplasmSearch');

const byPuiAnswer = z
  .object({
    matches: z.array(
      z.object({ germplasmDbId: z.string(), germplasmName: text, accessionNumber: text }),
    ),
    more: z.boolean().describe('More germplasm carry this PUI than are listed.'),
  })
  .openapi('GermplasmByPui');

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

export const searchRoute = createRoute({
  method: 'get',
  path: '/germplasm',
  permission: PERMISSION_READ,
  request: { query: searchQuery },
  responses: {
    200: {
      description: 'One page of the germplasm that match, searched on the BrAPI server.',
      content: { 'application/json': { schema: searchAnswer } },
    },
    ...failures,
  },
});

export const byPuiRoute = createRoute({
  method: 'get',
  path: '/germplasm/by-pui',
  permission: PERMISSION_READ,
  request: {
    query: z.strictObject({
      pui: z.string().trim().min(1).max(500).describe('The PUI, exactly.'),
    }),
  },
  responses: {
    200: {
      description:
        'The germplasm with exactly this PUI: none, one, or several where the server repeats PUIs.',
      content: { 'application/json': { schema: byPuiAnswer } },
    },
    ...failures,
  },
});

/** The list field's lines: trimmed, without empty lines, at most `MAX_LIST_VALUES` of at most 200 characters. */
function listValues(list: string | undefined): string[] | undefined {
  if (list === undefined) return undefined;
  const values = list
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const problems = [];
  if (values.length > MAX_LIST_VALUES)
    problems.push({ in: 'query', path: 'list', message: `at most ${MAX_LIST_VALUES} lines` });
  values.forEach((line, index) => {
    if (line.length > MAX_VALUE)
      problems.push({ in: 'query', path: `list.${index}`, message: 'is too long' });
  });
  if (problems.length > 0) throw new Invalid('The request is not valid.', problems);
  return values;
}

export function registerSearchRoutes(r: RouteRegistrar, search: () => SearchService) {
  // `/germplasm/by-pui` before any `/germplasm/{germplasmDbId}`, so the path is not read as a DbId.
  r.internal(byPuiRoute, (async (c) => {
    const { pui } = c.req.valid('query');
    return c.json(await search().byPui(c.get('actor'), pui), 200);
  }) satisfies RouteHandler<typeof byPuiRoute, AppEnv>);

  r.internal(searchRoute, (async (c) => {
    const query = c.req.valid('query');
    if (query.q && query.list?.trim())
      throw new Invalid('The request is not valid.', [
        { in: 'query', path: 'list', message: 'give either q or list' },
      ]);
    const { rows, ...answer } = await search().search(c.get('actor'), {
      q: query.q || undefined,
      list: listValues(query.list),
      genus: query.genus || undefined,
      species: query.species || undefined,
      crop: query.crop || undefined,
      page: query.page,
      pageSize: query.pageSize,
    });
    return c.json({ ...answer, result: rows }, 200);
  }) satisfies RouteHandler<typeof searchRoute, AppEnv>);
}
