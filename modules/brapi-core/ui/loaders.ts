// What the list pages need before they render: one page of their list from brapi.core's routes. A BrAPI failure (busy,
// unreachable, a list over the limit) and an address the list cannot read come back as data, so the page draws inside
// the shell with a message instead of the error page (DivPortal ADR-0005, section 9).
import type { UiLoadContext } from '@divportal/contracts';
import { ApiError, unwrap } from '@divportal/contracts/client';

export const LIST_PATHS = {
  programs: '/programs',
  trials: '/trials',
  studies: '/studies',
  locations: '/locations',
} as const;
export type ListName = keyof typeof LIST_PATHS;

/** Why a list could not be shown. */
export type ListFailure =
  | { kind: 'busy'; retryAfterSeconds: number }
  | { kind: 'unavailable' }
  | { kind: 'too-large' }
  | { kind: 'invalid' };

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

export function failureOfList(error: unknown): ListFailure {
  if (!(error instanceof ApiError)) throw error;
  if (error.type === 'brapi-busy')
    return { kind: 'busy', retryAfterSeconds: error.retryAfterSeconds ?? 10 };
  if (error.type === 'brapi-unavailable') return { kind: 'unavailable' };
  if (error.type === 'brapi-list-too-large') return { kind: 'too-large' };
  if (error.status === 422) return { kind: 'invalid' };
  throw error;
}

async function load<T>(name: ListName, url: URL, request: (query: never) => Promise<T>) {
  try {
    return {
      name,
      search: url.search,
      answer: await request(listQuery(url) as never),
      failure: undefined,
    };
  } catch (error) {
    return { name, search: url.search, answer: undefined, failure: failureOfList(error) };
  }
}

export const loadPrograms = ({ api, url }: UiLoadContext) =>
  load('programs', url, (query) => unwrap(api.GET('/programs', { params: { query } })));
export const loadTrials = ({ api, url }: UiLoadContext) =>
  load('trials', url, (query) => unwrap(api.GET('/trials', { params: { query } })));
export const loadStudies = ({ api, url }: UiLoadContext) =>
  load('studies', url, (query) => unwrap(api.GET('/studies', { params: { query } })));
export const loadLocations = ({ api, url }: UiLoadContext) =>
  load('locations', url, (query) => unwrap(api.GET('/locations', { params: { query } })));

export type ProgramsData = Awaited<ReturnType<typeof loadPrograms>>;
export type TrialsData = Awaited<ReturnType<typeof loadTrials>>;
export type StudiesData = Awaited<ReturnType<typeof loadStudies>>;
export type LocationsData = Awaited<ReturnType<typeof loadLocations>>;
export type ListData = ProgramsData | TrialsData | StudiesData | LocationsData;
