// The germplasm search (DivPortal ADR-0006, section 2): every search goes to the BrAPI server and is paged by it;
// brapi.germplasm never reads the whole germplasm list. BrAPI's filters match exactly, so the form offers two modes:
//
// - lookup: a name, accession number or PUI (the quick box), or a list of them, matched exactly. BrAPI ANDs across
//   fields, so "name or accession number" is two searches, merged; each answer is small, and read as one page;
// - browse: genus, species and crop (or nothing), one search paged by the server.
//
// Genus, species and crop narrow both modes. `brapi.client` chooses `POST search/germplasm` or a filtered `GET`.
import { DomainError, type Actor } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { AuthzService } from '@divportal/core-authz/public';
import {
  asProblem,
  BrapiError,
  type BrapiClient,
  type SearchFilter,
} from '@divportal/brapi-client/public';
import { rowOf, type GermplasmRow } from './rows.ts';

export const PERMISSION_READ = 'brapi.germplasm.read';

/** Every BrAPI call brapi.germplasm makes (ADR-0006, section 1). */
export const CALLS = {
  germplasm: { service: 'germplasm', method: 'GET' },
  search: { service: 'search/germplasm', method: 'POST' },
  one: { service: 'germplasm/{germplasmDbId}', method: 'GET' },
  mcpd: { service: 'germplasm/{germplasmDbId}/mcpd', method: 'GET' },
  units: { service: 'observationunits', method: 'GET' },
} as const satisfies Record<string, BrapiCall>;

/** The most rows one lookup search reads (one page each); more says "refine the search". */
export const LOOKUP_LIMIT = 100;
/** The most matches of a PUI the by-PUI route lists. */
export const PUI_MATCHES = 20;

/** The problem type of a search that needs several values in one field from a server without `POST search`. */
export const SEARCH_NOT_SUPPORTED = 'search-not-supported';

export class SearchNotSupported extends DomainError {
  constructor() {
    super(
      422,
      'Unprocessable Content',
      'This BrAPI server can only search one value per field.',
      undefined,
      SEARCH_NOT_SUPPORTED,
    );
  }
}

/** The search form, validated by the route. */
export interface SearchForm {
  /** The quick box: one name, accession number or PUI. */
  q?: string;
  /** Names, accession numbers or PUIs, one per line (needs `POST search/germplasm` for more than one). */
  list?: readonly string[];
  genus?: string;
  species?: string;
  crop?: string;
  page: number;
  pageSize: number;
}

export type SearchPlan =
  { mode: 'lookup'; searches: SearchFilter[] } | { mode: 'browse'; filter: SearchFilter };

/**
 * Whether a value is a PUI rather than a name: a URL (`https://doi.org/…`), a `doi:` or `urn:` identifier, or a bare
 * DOI (`10.25642/…`). Anything else, `HOR 1000` and `IPK:HOR 1000` included, is searched as a name and an accession
 * number.
 */
export function looksLikePui(value: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:\/\/|doi:|urn:|10\.\d{4,}\/)/i.test(value);
}

/** The form as BrAPI search filters (the body of `POST search/germplasm`; `brapi.client` maps it to a `GET`). */
export function planSearch(form: Omit<SearchForm, 'page' | 'pageSize'>): SearchPlan {
  const narrow: Record<string, string[]> = {};
  if (form.genus) narrow.genus = [form.genus];
  if (form.species) narrow.species = [form.species];
  if (form.crop) narrow.commonCropNames = [form.crop];
  const values = form.q ? [form.q] : [...new Set(form.list ?? [])];
  if (values.length === 0) return { mode: 'browse', filter: narrow };
  const puis = values.filter(looksLikePui);
  const names = values.filter((value) => !looksLikePui(value));
  const searches: SearchFilter[] = [];
  if (puis.length > 0) searches.push({ germplasmPUIs: puis, ...narrow });
  if (names.length > 0)
    searches.push({ germplasmNames: names, ...narrow }, { accessionNumbers: names, ...narrow });
  return { mode: 'lookup', searches };
}

/** Whether a plan sends several values in one field, which only `POST search/germplasm` can. */
export function needsSeveralValues(plan: SearchPlan): boolean {
  const filters = plan.mode === 'browse' ? [plan.filter] : plan.searches;
  return filters.some((filter) =>
    Object.values(filter).some((value) => Array.isArray(value) && value.length > 1),
  );
}

export interface SearchResult {
  mode: SearchPlan['mode'];
  rows: GermplasmRow[];
  page: number;
  pageSize: number;
  /** All matches, when known: the server's `totalCount` (browse) or the merged rows (lookup). */
  total: number | null;
  /** Whether a page follows this one. */
  hasMore: boolean;
  /** A lookup found more than `LOOKUP_LIMIT` rows for one of its searches; only those are shown. */
  truncated: boolean;
  /** Whether this server can search several values per field (`POST search/germplasm` offered). */
  multiValue: boolean;
}

export interface PuiMatch {
  germplasmDbId: string;
  germplasmName: string | null;
  accessionNumber: string | null;
}

export interface SearchService {
  search(actor: Actor, form: SearchForm): Promise<SearchResult>;
  /** The germplasm with exactly this PUI (none, one, or several on a server where PUIs repeat). */
  byPui(actor: Actor, pui: string): Promise<{ matches: PuiMatch[]; more: boolean }>;
}

const rowsOf = (data: readonly unknown[]) =>
  data.map(rowOf).filter((row): row is GermplasmRow => row !== undefined);

/** A refused multi-valued `GET` as the form's 422; any other BrAPI failure as its problem. */
async function searching<T>(work: () => Promise<T>): Promise<T> {
  return asProblem(async () => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof BrapiError && error.kind === 'query-not-supported')
        throw new SearchNotSupported();
      throw error;
    }
  });
}

export function createSearchService(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
}): SearchService {
  return {
    async search(actor, form) {
      await deps.authz.require(actor, PERMISSION_READ);
      const client = deps.client();
      const plan = planSearch(form);
      const multiValue = await client.may(CALLS.search);
      if (!multiValue && needsSeveralValues(plan)) throw new SearchNotSupported();
      const { page, pageSize } = form;

      if (plan.mode === 'browse') {
        const answer = await searching(() =>
          client.searchPage('germplasm', plan.filter, { page, pageSize }),
        );
        const total = answer.pagination?.totalCount ?? null;
        return {
          mode: 'browse',
          rows: rowsOf(answer.data),
          page,
          pageSize,
          total,
          hasMore: total !== null ? (page + 1) * pageSize < total : answer.data.length >= pageSize,
          truncated: false,
          multiValue,
        };
      }

      const answers = await searching(() =>
        Promise.all(
          plan.searches.map((filter) =>
            client.searchPage('germplasm', filter, { page: 0, pageSize: LOOKUP_LIMIT }),
          ),
        ),
      );
      const merged = new Map<string, GermplasmRow>();
      let truncated = false;
      for (const answer of answers) {
        const total = answer.pagination?.totalCount;
        if (
          (typeof total === 'number' && total > answer.data.length) ||
          answer.data.length >= LOOKUP_LIMIT
        )
          truncated = true;
        for (const row of rowsOf(answer.data))
          if (!merged.has(row.germplasmDbId)) merged.set(row.germplasmDbId, row);
      }
      const rows = [...merged.values()];
      return {
        mode: 'lookup',
        rows: rows.slice(page * pageSize, (page + 1) * pageSize),
        page,
        pageSize,
        total: rows.length,
        hasMore: (page + 1) * pageSize < rows.length,
        truncated,
        multiValue,
      };
    },

    async byPui(actor, pui) {
      await deps.authz.require(actor, PERMISSION_READ);
      const answer = await searching(() =>
        deps
          .client()
          .searchPage('germplasm', { germplasmPUIs: [pui] }, { page: 0, pageSize: PUI_MATCHES }),
      );
      // Only exact matches: a server that ignored the filter must not send the reader somewhere else.
      const matches = rowsOf(answer.data)
        .filter((row) => row.germplasmPUI === pui)
        .map(({ germplasmDbId, germplasmName, accessionNumber }) => ({
          germplasmDbId,
          germplasmName,
          accessionNumber,
        }));
      const total = answer.pagination?.totalCount;
      return { matches, more: typeof total === 'number' && total > answer.data.length };
    },
  };
}
