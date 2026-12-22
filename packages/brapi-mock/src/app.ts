// A small BrAPI 2.1 server for tests and E2E (DivPortal ADR-0004, section 11). It answers the calls the fixture set's
// `/serverinfo` lists, from the fixture objects, and can be switched:
//
// - `calls`: a call switched off answers 404 and disappears from `/serverinfo`;
// - `searchAsync`: `POST search/{entity}` answers 202 with a `searchResultsDbId`, and the first poll answers 202 again;
// - `refuse`: the next `count` requests answer `status` (429, 503, or a 3xx), with `Retry-After` and `Location` when given;
// - `delayMs`: every answer waits this long (to see concurrency).
//
// Generic, like the client: no endpoint knows a server. Filters compare a query parameter (or a search body field,
// plural or not) with the field of the same name; lists match any of their values.
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import type { FixtureSet, ServerCall } from './fixtures.ts';

export const BASE_PATH = '/brapi/v2';

export interface Switches {
  /** `'GET studies'` → false switches the call off. */
  calls: Record<string, boolean>;
  searchAsync: boolean;
  refuse?: { status: number; retryAfterSeconds?: number; location?: string; count: number };
  delayMs: number;
}

export interface RecordedRequest {
  method: string;
  /** Below the base path, without the query: `studies`, `search/germplasm`. */
  path: string;
  query: Record<string, string>;
  body?: unknown;
  /** Whether a bearer token came (never the token itself). */
  bearer: boolean;
  at: number;
}

export interface MockState {
  switches: Switches;
  requests: RecordedRequest[];
  /** Requests being answered right now, and the most at once. */
  inFlight: { now: number; max: number };
}

export const defaultSwitches = (): Switches => ({ calls: {}, searchAsync: false, delayMs: 0 });

const envelope = (result: unknown, pagination?: Record<string, number>) => ({
  metadata: { datafiles: [], status: [], ...(pagination ? { pagination } : {}) },
  result,
});

const statusEnvelope = (message: string) => ({
  metadata: { datafiles: [], status: [{ message, messageType: 'ERROR' }] },
  result: null,
});

/** `studies/{studyDbId}` → a matcher of `studies/abc` that answers `{ studyDbId: 'abc' }`. */
function templateOf(service: string) {
  const names: string[] = [];
  const pattern = service
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map((segment) => {
      const match = /^\{(.+)\}$/.exec(segment);
      if (!match) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(match[1]!);
      return '([^/]+)';
    })
    .join('/');
  const regex = new RegExp(`^${pattern}$`);
  return (path: string): Record<string, string> | undefined => {
    const match = regex.exec(path);
    if (!match) return undefined;
    return Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(match[i + 1]!)]));
  };
}

const singular = (field: string) => [field, field.replace(/ies$/, 'y'), field.replace(/s$/, '')];

/** Whether an object matches every filter: a field equals the value, or one of the values of a list. */
function matches(item: unknown, filters: Record<string, unknown>): boolean {
  for (const [field, wanted] of Object.entries(filters)) {
    if (wanted === null || wanted === undefined) continue;
    const values = (Array.isArray(wanted) ? wanted : [wanted]).map(String);
    if (values.length === 0) continue;
    // Some lists hold plain values (`studytypes`): they have no fields to filter on.
    if (item === null || typeof item !== 'object') return false;
    const name = singular(field).find((candidate) => candidate in item);
    if (name === undefined) return false;
    const actual = (item as Record<string, unknown>)[name];
    const actualValues = Array.isArray(actual) ? actual.map(String) : [String(actual)];
    if (!actualValues.some((value) => values.includes(value))) return false;
  }
  return true;
}

function paginate(items: unknown[], page: number, pageSize: number) {
  const start = page * pageSize;
  return {
    data: items.slice(start, start + pageSize),
    pagination: {
      currentPage: page,
      pageSize,
      totalCount: items.length,
      totalPages: Math.ceil(items.length / pageSize),
    },
  };
}

const pagingOf = (source: Record<string, unknown>) => {
  const page = Number(source.page ?? 0);
  const pageSize = Number(source.pageSize ?? 1000);
  if (!Number.isInteger(page) || page < 0 || !Number.isInteger(pageSize) || pageSize < 1)
    return undefined;
  return { page, pageSize };
};

export function createMockApp(
  fixtures: FixtureSet,
  /** `token` undefined: a public server, which answers without one. */
  options: { token: string | undefined; state: MockState },
) {
  const { state } = options;
  const offered = () =>
    fixtures.serverinfo.calls
      .map((call): ServerCall => ({
        ...call,
        methods: call.methods.filter(
          (method) => state.switches.calls[`${method.toUpperCase()} ${call.service}`] !== false,
        ),
      }))
      .filter((call) => call.methods.length > 0);
  const searches = new Map<
    string,
    { entity: string; filters: Record<string, unknown>; polls: number }
  >();

  const entityItems = (entity: string) => fixtures.entities[entity] ?? [];

  /** The answer of a call the fixture set offers, or `undefined` when it has none. */
  function answer(service: string, params: Record<string, string>, input: Record<string, unknown>) {
    const segments = service.split('/');
    // A list: `germplasm`, `studies`.
    if (segments.length === 1) {
      const paging = pagingOf(input);
      if (!paging) return { status: 400, body: statusEnvelope('Invalid page or pageSize') };
      const filters = Object.fromEntries(
        Object.entries(input).filter(([key]) => key !== 'page' && key !== 'pageSize'),
      );
      const found = entityItems(service).filter((item) => matches(item, filters));
      const { data, pagination } = paginate(found, paging.page, paging.pageSize);
      return { status: 200, body: envelope({ data }, pagination) };
    }
    // One object: `studies/{studyDbId}`.
    if (segments.length === 2 && segments[1]!.startsWith('{')) {
      const [name, value] = Object.entries(params)[0]!;
      const item = entityItems(segments[0]!).find(
        (candidate) =>
          candidate !== null &&
          typeof candidate === 'object' &&
          (candidate as Record<string, unknown>)[name] === value,
      );
      return item
        ? { status: 200, body: envelope(item) }
        : { status: 404, body: statusEnvelope('Not found') };
    }
    // Below an object: `germplasm/{germplasmDbId}/mcpd`.
    const key = segments.filter((segment) => !segment.startsWith('{')).join('__');
    const parent = Object.values(params)[0]!;
    const item = fixtures.details[key]?.[parent];
    return item
      ? { status: 200, body: envelope(item) }
      : { status: 404, body: statusEnvelope('Not found') };
  }

  const app = new Hono().basePath(BASE_PATH);

  app.all('/*', async (c: Context) => {
    const path = c.req.path.slice(BASE_PATH.length).replace(/^\/+|\/+$/g, '');
    const method = c.req.method.toUpperCase();
    const query = Object.fromEntries(new URL(c.req.url).searchParams);
    let body: unknown;
    if (method === 'POST') body = await c.req.json().catch(() => undefined);
    const header = c.req.header('authorization') ?? '';
    const bearer = /^Bearer \S+$/.test(header);
    state.requests.push({
      method,
      path,
      query,
      ...(body === undefined ? {} : { body }),
      bearer,
      at: Date.now(),
    });
    state.inFlight.now += 1;
    state.inFlight.max = Math.max(state.inFlight.max, state.inFlight.now);
    try {
      if (state.switches.delayMs > 0)
        await new Promise((resolve) => setTimeout(resolve, state.switches.delayMs));
      if (options.token !== undefined && header !== `Bearer ${options.token}`) {
        c.header('www-authenticate', 'Bearer');
        return c.json(statusEnvelope('Not signed in'), 401);
      }
      const refuse = state.switches.refuse;
      if (refuse && refuse.count > 0) {
        refuse.count -= 1;
        if (refuse.retryAfterSeconds !== undefined)
          c.header('retry-after', String(refuse.retryAfterSeconds));
        if (refuse.location !== undefined) c.header('location', refuse.location);
        return c.json(statusEnvelope('Refused by a switch'), refuse.status as 429);
      }

      if (method === 'GET' && path === 'serverinfo') {
        return c.json(envelope({ ...fixtures.serverinfo, calls: offered() }));
      }

      // The poll of an asynchronous search: implied by the POST, so not in /serverinfo.
      const poll = /^search\/([a-z]+)\/([^/]+)$/.exec(path);
      if (method === 'GET' && poll) {
        const search = searches.get(poll[2]!);
        if (!search || search.entity !== poll[1])
          return c.json(statusEnvelope('Unknown search'), 404);
        if (search.polls === 0) {
          search.polls += 1;
          return c.json(envelope({ searchResultsDbId: poll[2] }), 202);
        }
        const result = answer(search.entity, {}, { ...search.filters, ...query });
        return c.json(result.body, result.status as 200);
      }

      const call = offered().find(
        (candidate) =>
          candidate.methods.map((m) => m.toUpperCase()).includes(method) &&
          templateOf(candidate.service)(path) !== undefined,
      );
      if (!call) return c.json(statusEnvelope('Not offered'), 404);
      const params = templateOf(call.service)(path)!;

      const search = /^search\/([a-z]+)$/.exec(path);
      if (method === 'POST' && search) {
        const input = (body ?? {}) as Record<string, unknown>;
        if (typeof input !== 'object' || Array.isArray(input))
          return c.json(statusEnvelope('The body must be a JSON object'), 400);
        if (state.switches.searchAsync) {
          const id = randomUUID();
          const filters = Object.fromEntries(
            Object.entries(input).filter(([key]) => key !== 'page' && key !== 'pageSize'),
          );
          searches.set(id, { entity: search[1]!, filters, polls: 0 });
          return c.json(envelope({ searchResultsDbId: id }), 202);
        }
        const result = answer(search[1]!, {}, input);
        return c.json(result.body, result.status as 200);
      }
      if (method !== 'GET') return c.json(statusEnvelope('Read-only mock'), 405);
      const result = answer(call.service.replace(/^\/+|\/+$/g, ''), params, query);
      return c.json(result.body, result.status as 200);
    } finally {
      state.inFlight.now -= 1;
    }
  });

  return app;
}
