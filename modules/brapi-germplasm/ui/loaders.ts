// What the germplasm pages need before they render. A BrAPI failure (busy, unreachable), a search the server cannot do
// and an address with invalid input come back as data, so the page draws inside the shell with a message instead of
// the error page (DivPortal ADR-0006, section 9).
import type { UiLoadContext } from '@divportal/contracts';
import { ApiError, unwrap } from '@divportal/contracts/client';

/** Why a search or a page could not be shown. */
export type Failure =
  | { kind: 'busy'; retryAfterSeconds: number }
  | { kind: 'unavailable'; timeout: boolean }
  | { kind: 'not-supported' }
  | { kind: 'invalid' };

export function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) throw error;
  if (error.type === 'brapi-busy')
    return { kind: 'busy', retryAfterSeconds: error.retryAfterSeconds ?? 10 };
  if (error.type === 'brapi-unavailable')
    return { kind: 'unavailable', timeout: /\(timeout\)/.test(error.message) };
  if (error.type === 'search-not-supported') return { kind: 'not-supported' };
  if (error.status === 422) return { kind: 'invalid' };
  throw error;
}

/** The fields of the search form, as the address carries them. */
export const SEARCH_FIELDS = ['q', 'list', 'genus', 'species', 'crop'] as const;

/** The address parameters the search route reads. */
export function searchQuery(url: URL): Record<string, string> {
  const query: Record<string, string> = {};
  for (const key of [...SEARCH_FIELDS, 'page', 'pageSize']) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') query[key] = value;
  }
  return query;
}

export async function loadSearch({ api, url }: UiLoadContext) {
  const query = searchQuery(url);
  try {
    return {
      search: url.search,
      answer: await unwrap(api.GET('/germplasm', { params: { query: query as never } })),
      failure: undefined,
    };
  } catch (error) {
    return { search: url.search, answer: undefined, failure: failureOf(error) };
  }
}

export type SearchData = Awaited<ReturnType<typeof loadSearch>>;
