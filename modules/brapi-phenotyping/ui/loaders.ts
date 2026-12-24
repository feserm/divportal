// What the pages of brapi.phenotyping need before they render. A BrAPI failure (busy, unreachable, a list over the
// limit) and an address the route cannot read come back as data, so the page draws inside the shell with a message
// instead of the error page (DivPortal ADR-0009, section 10).
import type { UiLoadContext } from '@divportal/contracts';
import { ApiError, unwrap } from '@divportal/contracts/client';

/** Why a list or a page could not be shown. */
export type Failure =
  | { kind: 'busy'; retryAfterSeconds: number }
  | { kind: 'unavailable' }
  | { kind: 'too-large' }
  | { kind: 'invalid' };

export function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) throw error;
  if (error.type === 'brapi-busy')
    return { kind: 'busy', retryAfterSeconds: error.retryAfterSeconds ?? 10 };
  if (error.type === 'brapi-unavailable') return { kind: 'unavailable' };
  if (error.type === 'brapi-list-too-large') return { kind: 'too-large' };
  if (error.status === 422) return { kind: 'invalid' };
  throw error;
}

/** The address parameters a list route reads: the text, the facets, the sort and the page. */
export function listQuery(url: URL): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    if (key.startsWith('f.')) query[key] = url.searchParams.getAll(key);
    else if (['q', 'sort', 'dir', 'page', 'pageSize'].includes(key))
      query[key] = url.searchParams.get(key)!;
  }
  return query;
}

export async function loadVariables({ api, url }: UiLoadContext) {
  try {
    const answer = await unwrap(
      api.GET('/variables', { params: { query: listQuery(url) as never } }),
    );
    return { search: url.search, answer, failure: undefined };
  } catch (error) {
    return { search: url.search, answer: undefined, failure: failureOf(error) };
  }
}

export type VariablesData = Awaited<ReturnType<typeof loadVariables>>;

/** One variable; one the server does not have is the shell's "not found". */
export async function loadVariable({ api, params }: UiLoadContext) {
  const observationVariableDbId = params.observationVariableDbId!;
  try {
    const variable = await unwrap(
      api.GET('/variables/{observationVariableDbId}', {
        params: { path: { observationVariableDbId } },
      }),
    );
    return { observationVariableDbId, variable, failure: undefined };
  } catch (error) {
    return { observationVariableDbId, variable: undefined, failure: failureOf(error) };
  }
}

export type VariableData = Awaited<ReturnType<typeof loadVariable>>;
export type VariableAnswer = NonNullable<VariableData['variable']>;
