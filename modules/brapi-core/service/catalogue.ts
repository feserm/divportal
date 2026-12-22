// The lists of brapi.core work on a whole catalogue read once (DivPortal ADR-0005, section 2): filtering, facet counts,
// free text, sorting and paging happen here, in plain functions, never as BrAPI calls. A list is described by a
// `ListSpec`: its facets (the values a row has for each), the fields free text searches, and its sort keys.

import { encodeValue } from './facet-values.ts';

export { decodeValue, encodeValue } from './facet-values.ts';

export interface FacetSpec<Row> {
  id: string;
  /** The raw values a row has for this facet: none, one, or several (the seasons of a study). */
  values: (row: Row) => readonly (string | null | undefined)[];
  /** The label of a raw value; the value itself when nothing better is known. */
  label: (value: string) => string;
}

export type SortValue = string | number | null | undefined;

export interface ListSpec<Row> {
  facets: readonly FacetSpec<Row>[];
  /** The fields free text searches. */
  text: (row: Row) => readonly (string | null | undefined)[];
  sorts: Readonly<Record<string, (row: Row) => SortValue>>;
  /** The stable tie-break and the row's identity. */
  key: (row: Row) => string;
}

export interface ListQuery {
  q?: string | undefined;
  /** Facet id → raw values (decoded). */
  facets: Readonly<Record<string, readonly string[]>>;
  sort: string;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface FacetOptionView {
  /** As it goes into the address (`encodeValue`). */
  value: string;
  label: string;
  count: number;
}

export interface FacetView {
  id: string;
  options: FacetOptionView[];
}

export interface ListResult<Row> {
  rows: Row[];
  /** Rows that match the text and every facet. */
  total: number;
  facets: FacetView[];
  /** Every matching row, in order: the map of the locations draws all of them, not one page. */
  matching: Row[];
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const present = (values: readonly (string | null | undefined)[]): string[] =>
  values.filter((value): value is string => typeof value === 'string' && value !== '');

function matchesText<Row>(spec: ListSpec<Row>, row: Row, needle: string | undefined): boolean {
  if (!needle) return true;
  return present(spec.text(row)).some((field) => field.toLowerCase().includes(needle));
}

function matchesFacet<Row>(facet: FacetSpec<Row>, row: Row, selected: readonly string[]) {
  if (selected.length === 0) return true;
  const values = present(facet.values(row));
  return values.some((value) => selected.includes(value));
}

/** Ascending order of two sort values: text by a numeric-aware collation, numbers by value; empty last. */
function compareValues(a: SortValue, b: SortValue): number {
  const empty = (value: SortValue) => value === null || value === undefined || value === '';
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * One page of a list: the rows that match the text and every facet, sorted (empty values last in both directions,
 * the key as tie-break), and each facet's options counted within the text and the other facets' selection. An option
 * with no row is left out unless it is selected.
 */
export function runList<Row>(
  rows: readonly Row[],
  spec: ListSpec<Row>,
  query: ListQuery,
): ListResult<Row> {
  const needle = query.q?.trim().toLowerCase() || undefined;
  const byText = rows.filter((row) => matchesText(spec, row, needle));
  const selectedOf = (id: string) => query.facets[id] ?? [];

  const matching = byText.filter((row) =>
    spec.facets.every((facet) => matchesFacet(facet, row, selectedOf(facet.id))),
  );

  const facets = spec.facets.map((facet): FacetView => {
    const counts = new Map<string, number>();
    for (const row of byText) {
      const others = spec.facets.every(
        (other) => other.id === facet.id || matchesFacet(other, row, selectedOf(other.id)),
      );
      if (!others) continue;
      for (const value of new Set(present(facet.values(row)))) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
    for (const value of selectedOf(facet.id)) if (!counts.has(value)) counts.set(value, 0);
    const options: FacetOptionView[] = [];
    for (const [raw, count] of counts) {
      const value = encodeValue(raw);
      if (value !== undefined) options.push({ value, label: facet.label(raw), count });
    }
    options.sort((a, b) => b.count - a.count || collator.compare(a.label, b.label));
    return { id: facet.id, options };
  });

  const sortKey = spec.sorts[query.sort];
  const sign = query.dir === 'desc' ? -1 : 1;
  const sorted = [...matching].sort((a, b) => {
    if (sortKey) {
      const [x, y] = [sortKey(a), sortKey(b)];
      const empty = (value: SortValue) => value === null || value === undefined || value === '';
      // Empty values stay last whichever the direction.
      if (empty(x) !== empty(y)) return empty(x) ? 1 : -1;
      const order = compareValues(x, y) * sign;
      if (order !== 0) return order;
    }
    return collator.compare(spec.key(a), spec.key(b));
  });

  const start = query.page * query.pageSize;
  return {
    rows: sorted.slice(start, start + query.pageSize),
    total: matching.length,
    facets,
    matching: sorted,
  };
}
