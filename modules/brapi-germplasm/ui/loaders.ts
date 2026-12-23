// What the germplasm pages need before they render. A BrAPI failure (busy, unreachable), a search the server cannot do
// and an address with invalid input come back as data, so the page draws inside the shell with a message instead of
// the error page (DivPortal ADR-0006, section 9).
import type { UiLoadContext } from '@divportal/contracts';
import { ApiError, unwrap } from '@divportal/contracts/client';
import { germplasmPath } from './paths.ts';

/** Why a search, a page or a section could not be shown. */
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

/** One germplasm; one the server does not have is the shell's "not found". */
export async function loadGermplasm({ api, params }: UiLoadContext) {
  const germplasmDbId = params.germplasmDbId!;
  try {
    const germplasm = await unwrap(
      api.GET('/germplasm/{germplasmDbId}', { params: { path: { germplasmDbId } } }),
    );
    return { germplasmDbId, germplasm, failure: undefined };
  } catch (error) {
    return { germplasmDbId, germplasm: undefined, failure: failureOf(error) };
  }
}

export type GermplasmData = Awaited<ReturnType<typeof loadGermplasm>>;
export type GermplasmAnswer = NonNullable<GermplasmData['germplasm']>;

/**
 * A link by PUI (`/germplasm/pui?id=<PUI>`): one match goes to its page; none or several are shown, so the reader
 * learns that the PUI is unknown here, or not unique on this server.
 */
export async function loadPui({ api, url, redirect }: UiLoadContext) {
  const pui = url.searchParams.get('id')?.trim() ?? '';
  if (pui === '') return { pui, answer: undefined, failure: { kind: 'invalid' } as Failure };
  let answer;
  try {
    answer = await unwrap(api.GET('/germplasm/by-pui', { params: { query: { pui } } }));
  } catch (error) {
    return { pui, answer: undefined, failure: failureOf(error) };
  }
  const only = answer.matches.length === 1 && !answer.more ? answer.matches[0]! : undefined;
  const path = only && germplasmPath(only.germplasmDbId);
  if (path) redirect(path);
  return { pui, answer, failure: undefined };
}

export type PuiData = Awaited<ReturnType<typeof loadPui>>;
