// What a module gets for `ctx.deps['brapi.client']`: a view made for it by the kernel (`consumerView`), which knows the
// module's id and its `brapi` declaration (DivPortal ADR-0004, section 3). Before any traffic, every call is checked:
//
// 1. a write is refused (only GET, and the POST of `search/*`);
// 2. the module declared the call (`brapi.requires` or `brapi.optional`);
// 3. the server offers it (`ctx.capabilities`, which offers nothing before /serverinfo was read).
//
// The polling call of a search, `GET search/{entity}/{searchResultsDbId}`, is implied by the POST (section 4).
import { callKey, type BrapiCall } from '@divportal/contracts/brapi';
import type { CapabilitiesApi, ServiceConsumer } from '@divportal/kernel';
import { SEARCH_GET_PARAMETERS } from '../generated/spec-index.ts';
import type { BrapiClientSettings } from '../settings-schema.ts';
import { entityOf } from './cache.ts';
import { listResultSchema, type Envelope, type Pagination } from './envelope.ts';
import { BrapiError } from './errors.ts';
import { sleep } from './limiter.ts';
import { quirksOf } from './quirks.ts';
import type { QueryValue, Requests, RequestOptions } from './requests.ts';

/** The schedule of polls of a `202` search: waits in ms, then every 5 s, up to `SEARCH_POLL_LIMIT_MS` in all. */
export const SEARCH_POLL_DELAYS_MS = [500, 1000, 2000, 4000];
export const SEARCH_POLL_EVERY_MS = 5000;
export const SEARCH_POLL_LIMIT_MS = 60_000;

export interface Page<T = unknown> {
  data: T[];
  pagination: Pagination | undefined;
  /** Whether the cache answered. */
  cached: boolean;
}

export interface PagingOptions extends Omit<RequestOptions, 'body' | 'noCache'> {
  /** At most the setting `pageSize`. */
  pageSize?: number;
  /** Lowers the setting `maxPages`; it is never raised. */
  maxPages?: number;
}

/** One page of a search (`searchPage`): which page, from 0, and its size (at most the setting `pageSize`). */
export interface SearchPageOptions extends Omit<RequestOptions, 'body' | 'noCache'> {
  page: number;
  pageSize?: number;
}

/** A search filter: the fields of the entity's `<Entity>SearchRequest`, without `page` and `pageSize`. */
export type SearchFilter = Readonly<
  Record<string, string | number | boolean | readonly (string | number)[] | null | undefined>
>;

/** Units per search under the quirk `observationsByUnit` (a `GET` takes one). */
export const UNITS_PER_SEARCH = 1000;

/** Whether a call only reads: `GET`, or the `POST` of a search. */
export const isRead = (call: BrapiCall) =>
  call.method === 'GET' || (call.method === 'POST' && call.service.startsWith('search/'));

export interface ClientCore {
  requests: Requests;
  settings: () => Promise<BrapiClientSettings>;
  capabilities: CapabilitiesApi;
  /** Waits between search polls; tests replace it. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

/**
 * The search decision (section 4): `POST search/{entity}` when the module declared it and the server offers it, else
 * a filtered `GET {entity}` when that is declared and offered, else refused with the reason of the `GET`.
 */
export async function chooseSearch(
  entity: string,
  allowed: (call: BrapiCall) => Promise<BrapiError | undefined>,
): Promise<{ via: 'post' | 'get'; call: BrapiCall }> {
  const post: BrapiCall = { service: `search/${entity}`, method: 'POST' };
  if ((await allowed(post)) === undefined) return { via: 'post', call: post };
  const get: BrapiCall = { service: entity, method: 'GET' };
  const refusal = await allowed(get);
  if (refusal) throw refusal;
  return { via: 'get', call: get };
}

/** A search filter as the query of `GET {entity}`: one value per field, and only fields that have a `GET` form. */
export function filterAsQuery(entity: string, filter: SearchFilter): Record<string, QueryValue> {
  const parameters = SEARCH_GET_PARAMETERS[entity] ?? {};
  const query: Record<string, QueryValue> = {};
  for (const [field, raw] of Object.entries(filter)) {
    if (raw === null || raw === undefined) continue;
    const values = Array.isArray(raw) ? raw : [raw];
    if (values.length === 0) continue;
    const parameter = parameters[field];
    if (!parameter || values.length > 1)
      throw new BrapiError('query-not-supported', { call: `GET ${entity}` });
    query[parameter] = values[0] as QueryValue;
  }
  return query;
}

export function createClient(core: ClientCore, consumer: ServiceConsumer) {
  const now = core.now ?? Date.now;
  const wait = core.sleep ?? sleep;
  const declared = new Set(
    [...(consumer.brapi.requires ?? []), ...(consumer.brapi.optional ?? [])].map(callKey),
  );

  /** Why the module may not make `call` now, or `undefined` when it may. */
  async function refusal(call: BrapiCall): Promise<BrapiError | undefined> {
    if (!isRead(call)) return new BrapiError('write-refused', { call });
    if (!declared.has(callKey(call))) return new BrapiError('not-declared', { call });
    if (!(await core.capabilities.offers(call))) return new BrapiError('not-offered', { call });
    return undefined;
  }

  async function gated(call: BrapiCall) {
    const refused = await refusal(call);
    if (refused) throw refused;
  }

  /** The page size of `call`'s entity (`pageSizes`, else `pageSize`), lowered by the caller, and the page cap. */
  async function limits(call: BrapiCall, options: PagingOptions) {
    const settings = await core.settings();
    const size = settings.pageSizes[entityOf(call.service)] ?? settings.pageSize;
    return {
      pageSize: Math.min(options.pageSize ?? size, size),
      maxPages: Math.min(options.maxPages ?? settings.maxPages, settings.maxPages),
    };
  }

  function pageOf(call: BrapiCall, envelope: Envelope, cached: boolean): Page {
    const result = listResultSchema.safeParse(envelope.result);
    if (!result.success) throw new BrapiError('invalid-response', { call });
    return {
      data: result.data.data,
      pagination: envelope.metadata.pagination ?? undefined,
      cached,
    };
  }

  /** Whether another page follows the page at `index` (0-based). */
  const more = (page: Page, index: number, pageSize: number) => {
    const total = page.pagination?.totalPages;
    if (total !== null && total !== undefined) return index + 1 < total;
    return page.data.length >= pageSize && page.data.length > 0;
  };

  /** Pages `0, 1, …` from `fetchPage` until the last, refusing to go past `maxPages`. */
  async function* paged(
    call: BrapiCall,
    fetchPage: (page: number, pageSize: number) => Promise<Page>,
    options: PagingOptions,
  ): AsyncGenerator<Page> {
    const limit = await limits(call, options);
    const { maxPages } = limit;
    let { pageSize } = limit;
    for (let index = 0; ; index += 1) {
      const page = await fetchPage(index, pageSize);
      // A server may answer smaller pages than asked for (the specification lets it cap the size). Follow its size,
      // so the next page starts where this one ended and a short page is judged against what the server sends.
      const served = page.pagination?.pageSize;
      if (
        typeof served === 'number' &&
        served > 0 &&
        served < pageSize &&
        page.data.length <= served
      )
        pageSize = served;
      yield page;
      if (!more(page, index, pageSize)) return;
      if (index + 1 >= maxPages) throw new BrapiError('too-large', { call });
    }
  }

  async function* items<T>(pages: AsyncIterable<Page>): AsyncGenerator<T> {
    for await (const page of pages) yield* page.data as T[];
  }

  const api = {
    /** Whether the module may make `call` now: declared, a read, and offered by the server. */
    async may(call: BrapiCall): Promise<boolean> {
      return (await refusal(call)) === undefined;
    },

    /** One request whose `result` is not a list (`GET studies/{studyDbId}`). */
    async get<T = unknown>(
      call: BrapiCall,
      options: Omit<RequestOptions, 'body' | 'noCache'> = {},
    ) {
      if (call.method !== 'GET') throw new BrapiError('write-refused', { call });
      await gated(call);
      const answer = await core.requests.request(call, options);
      return { result: answer.envelope.result as T, metadata: answer.envelope.metadata };
    },

    /** The pages of a list call (`GET studies`), following `metadata.pagination`. */
    pages(call: BrapiCall, options: PagingOptions = {}): AsyncGenerator<Page> {
      return (async function* () {
        if (call.method !== 'GET') throw new BrapiError('write-refused', { call });
        await gated(call);
        yield* paged(
          call,
          async (page, pageSize) => {
            const answer = await core.requests.request(call, {
              ...options,
              query: { ...options.query, page, pageSize },
            });
            return pageOf(call, answer.envelope, answer.cached);
          },
          options,
        );
      })();
    },

    /** The items of a list call, across its pages. */
    list<T = unknown>(call: BrapiCall, options: PagingOptions = {}): AsyncGenerator<T> {
      return items<T>(api.pages(call, options));
    },

    /**
     * The items matching `filter`, through `POST search/{entity}` or, without it, a filtered `GET {entity}`
     * (section 4). A `202` is polled until the results are ready.
     */
    search<T = unknown>(
      entity: string,
      filter: SearchFilter,
      options: PagingOptions = {},
    ): AsyncGenerator<T> {
      return items<T>(api.searchPages(entity, filter, options));
    },

    searchPages(
      entity: string,
      filter: SearchFilter,
      options: PagingOptions = {},
    ): AsyncGenerator<Page> {
      return (async function* () {
        const units = await unitsInstead(entity, filter, options);
        if (units) {
          yield* byUnits(units, filter, options);
          return;
        }
        const { via, call } = await chooseSearch(entity, refusal);
        if (via === 'get') {
          const query = { ...options.query, ...filterAsQuery(entity, filter) };
          yield* paged(
            call,
            async (page, pageSize) => {
              const answer = await core.requests.request(call, {
                ...options,
                query: { ...query, page, pageSize },
              });
              return pageOf(call, answer.envelope, answer.cached);
            },
            options,
          );
          return;
        }
        let searchResultsDbId: string | undefined;
        const poll: BrapiCall = {
          service: `search/${entity}/{searchResultsDbId}`,
          method: 'GET',
        };
        yield* paged(
          call,
          async (page, pageSize) => {
            if (searchResultsDbId === undefined) {
              const answer = await core.requests.request(call, {
                ...options,
                body: { ...filter, page, pageSize },
              });
              if (answer.status === 200) return pageOf(call, answer.envelope, answer.cached);
              searchResultsDbId = idOf(answer.envelope, call);
            }
            return pageOf(
              poll,
              await pollResults(poll, searchResultsDbId, page, pageSize, options.signal),
              false,
            );
          },
          options,
        );
      })();
    },

    /**
     * One page (from 0) of a search, for a caller that pages through the server's results itself instead of reading
     * them all (DivPortal ADR-0006, section 2). The same choice of `POST` or `GET` as `search`; a `202` is polled for
     * this page only.
     */
    async searchPage<T = unknown>(
      entity: string,
      filter: SearchFilter,
      options: SearchPageOptions,
    ): Promise<Page<T>> {
      const { via, call } = await chooseSearch(entity, refusal);
      const { pageSize } = await limits(call, options);
      const { page, ...rest } = options;
      if (via === 'get') {
        const answer = await core.requests.request(call, {
          ...rest,
          query: { ...rest.query, ...filterAsQuery(entity, filter), page, pageSize },
        });
        return pageOf(call, answer.envelope, answer.cached) as Page<T>;
      }
      const answer = await core.requests.request(call, {
        ...rest,
        body: { ...filter, page, pageSize },
      });
      if (answer.status === 200) return pageOf(call, answer.envelope, answer.cached) as Page<T>;
      const poll: BrapiCall = { service: `search/${entity}/{searchResultsDbId}`, method: 'GET' };
      const id = idOf(answer.envelope, call);
      return pageOf(
        poll,
        await pollResults(poll, id, page, pageSize, options.signal),
        false,
      ) as Page<T>;
    },
  };
  return api;

  /**
   * Quirk `observationsByUnit`: the ids of the units of the filter's studies, when observations are searched by study
   * on a server that answers none to that filter; else `undefined`, and the search goes as asked.
   */
  async function unitsInstead(
    entity: string,
    filter: SearchFilter,
    options: PagingOptions,
  ): Promise<string[] | undefined> {
    const studies = filter.studyDbIds;
    if (entity !== 'observations' || !Array.isArray(studies) || studies.length === 0)
      return undefined;
    if (filter.observationUnitDbIds !== undefined) return undefined;
    if (!quirksOf(await core.settings()).enabled('observationsByUnit')) return undefined;
    const ids: string[] = [];
    for await (const page of api.searchPages(
      'observationunits',
      { studyDbIds: studies },
      { signal: options.signal },
    ))
      for (const unit of page.data as { observationUnitDbId?: unknown }[])
        if (typeof unit.observationUnitDbId === 'string') ids.push(unit.observationUnitDbId);
    return ids;
  }

  /** The observations of `units`, in batches: `UNITS_PER_SEARCH` per `POST`, one per `GET`. */
  async function* byUnits(
    units: readonly string[],
    filter: SearchFilter,
    options: PagingOptions,
  ): AsyncGenerator<Page> {
    const { via } = await chooseSearch('observations', refusal);
    const size = via === 'post' ? UNITS_PER_SEARCH : 1;
    const rest = Object.fromEntries(
      Object.entries(filter).filter(([field]) => field !== 'studyDbIds'),
    );
    for (let at = 0; at < units.length; at += size)
      yield* api.searchPages(
        'observations',
        { ...rest, observationUnitDbIds: units.slice(at, at + size) },
        options,
      );
  }

  /** Asks for one page of a search's results, waiting while the server answers `202`. */
  async function pollResults(
    poll: BrapiCall,
    id: string,
    page: number,
    pageSize: number,
    signal?: AbortSignal,
  ): Promise<Envelope> {
    const started = now();
    for (let attempt = 0; ; attempt += 1) {
      const answer = await core.requests.request(poll, {
        path: { searchResultsDbId: id },
        query: { page, pageSize },
        noCache: true,
        ...(signal ? { signal } : {}),
      });
      if (answer.status === 200) return answer.envelope;
      const delay = SEARCH_POLL_DELAYS_MS[attempt] ?? SEARCH_POLL_EVERY_MS;
      if (now() - started + delay > SEARCH_POLL_LIMIT_MS)
        throw new BrapiError('timeout', { call: poll });
      await wait(delay, signal);
    }
  }
}

function idOf(envelope: Envelope, call: BrapiCall): string {
  const result = envelope.result as { searchResultsDbId?: unknown } | null;
  const id = result?.searchResultsDbId;
  if (typeof id !== 'string' || id === '') throw new BrapiError('invalid-response', { call });
  return id;
}

export type BrapiClient = ReturnType<typeof createClient>;
