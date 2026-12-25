// What the pages of brapi.phenotyping need before they render. A BrAPI failure (busy, unreachable, a list over the
// limit) and an address the route cannot read come back as data, so the page draws inside the shell with a message
// instead of the error page (DivPortal ADR-0009, section 10).
import type { UiLoadContext } from '@divportal/contracts';
import { ApiError, unwrap } from '@divportal/contracts/client';

/** A study's size, as a refused results view lists it. */
export interface StudySize {
  studyDbId: string;
  units: number;
  observations: number;
  calls: number;
}

/** Why a list or a page could not be shown. */
export type Failure =
  | { kind: 'busy'; retryAfterSeconds: number }
  | { kind: 'unavailable' }
  | { kind: 'too-large' }
  | {
      kind: 'results-too-large';
      studies: StudySize[];
      limits: { calls: number; observations: number };
    }
  | { kind: 'invalid' };

export function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) throw error;
  if (error.type === 'results-too-large') {
    const problem = (error.problem ?? {}) as {
      studies?: StudySize[];
      limits?: { calls: number; observations: number };
    };
    return {
      kind: 'results-too-large',
      studies: problem.studies ?? [],
      limits: problem.limits ?? { calls: 0, observations: 0 },
    };
  }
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

/** Every trial with its studies: the entry to the trial results. */
export async function loadTrialList({ api }: UiLoadContext) {
  try {
    return { answer: await unwrap(api.GET('/results/trials')), failure: undefined };
  } catch (error) {
    return { answer: undefined, failure: failureOf(error) };
  }
}

export type TrialListData = Awaited<ReturnType<typeof loadTrialList>>;

/** The address parameters the results routes read; repeatable ones as lists. */
const REPEATED = ['f.study', 'f.location', 'f.season', 'cols'];
const SINGLE = ['level', 'rows', 'agg', 'at', 'sort', 'dir', 'page', 'pageSize', 'by', 'n'];

export function resultsQuery(url: URL): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const key of REPEATED) {
    const values = url.searchParams.getAll(key);
    if (values.length > 0) query[key] = values;
  }
  for (const key of SINGLE) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') query[key] = value;
  }
  return query;
}

/** One page of a trial's results. */
export async function loadResults({ api, params, url }: UiLoadContext) {
  const trialDbId = params.trialDbId!;
  try {
    const answer = await unwrap(
      api.GET('/trials/{trialDbId}/results', {
        params: { path: { trialDbId }, query: resultsQuery(url) as never },
      }),
    );
    return { trialDbId, search: url.search, answer, failure: undefined };
  } catch (error) {
    return { trialDbId, search: url.search, answer: undefined, failure: failureOf(error) };
  }
}

export type ResultsData = Awaited<ReturnType<typeof loadResults>>;
export type ResultsAnswer = NonNullable<ResultsData['answer']>;

/** One variable's distribution in a trial's results. */
export async function loadDistribution({ api, params, url }: UiLoadContext) {
  const trialDbId = params.trialDbId!;
  const observationVariableDbId = params.observationVariableDbId!;
  try {
    const answer = await unwrap(
      api.GET('/trials/{trialDbId}/results/variables/{observationVariableDbId}', {
        params: {
          path: { trialDbId, observationVariableDbId },
          query: resultsQuery(url) as never,
        },
      }),
    );
    return { trialDbId, observationVariableDbId, search: url.search, answer, failure: undefined };
  } catch (error) {
    return {
      trialDbId,
      observationVariableDbId,
      search: url.search,
      answer: undefined,
      failure: failureOf(error),
    };
  }
}

export type DistributionData = Awaited<ReturnType<typeof loadDistribution>>;
export type DistributionAnswer = NonNullable<DistributionData['answer']>;

/** One observation unit; one the server does not have is the shell's "not found". */
export async function loadUnit({ api, params }: UiLoadContext) {
  const observationUnitDbId = params.observationUnitDbId!;
  try {
    const unit = await unwrap(
      api.GET('/observationunits/{observationUnitDbId}', {
        params: { path: { observationUnitDbId } },
      }),
    );
    return { observationUnitDbId, unit, failure: undefined };
  } catch (error) {
    return { observationUnitDbId, unit: undefined, failure: failureOf(error) };
  }
}

export type UnitData = Awaited<ReturnType<typeof loadUnit>>;
export type UnitAnswer = NonNullable<UnitData['unit']>;
