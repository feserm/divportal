// The distribution of one variable in a trial's results (DivPortal ADR-0009, section 4): its summary statistics, a
// histogram and a box per study or location, the extreme accessions by their mean, and the variable over time. Its
// values are the cells of the units in the view's filtered set (one per unit), so it reads nothing the table did not.
import { withPuis, type PuiReader } from './puis.ts';
import { Invalid, type Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import { asProblem } from '@divportal/brapi-client/public';
import type { ExploreService } from '@divportal/brapi-core/public';
import { PERMISSION_READ } from './calls.ts';
import {
  cellOf,
  germplasmGroups,
  select,
  type Selection,
  type UnitRow,
  type ViewFilters,
} from './results.ts';
import type { ResultsSource } from './source.ts';
import {
  box,
  extremes,
  histogram,
  summarise,
  type Bin,
  type Box,
  type Summary,
} from './statistics.ts';
import { dayOf, isCategorical, parseNumber, parseTimestamp, type DataType } from './values.ts';
import type { VariableSummary } from './variables.ts';

/** The most lines of germplasm in the chart over time (ADR-0009, section 4). */
export const MAX_GERMPLASM_LINES = 10;

export interface DistributionQuery extends ViewFilters {
  by: 'study' | 'location';
  /** The top and bottom `n` accessions, 1–100. */
  n: number;
}

export interface Extreme {
  germplasmDbId: string | null;
  germplasmName: string | null;
  /** `null`: the germplasm has none; undefined: it could not be asked. */
  germplasmPUI?: string | null;
  /** The mean of its units' cells (raw). */
  mean: number;
  rank: number;
  units: number;
  studies: number;
}

export interface Distribution {
  trial: { trialDbId: string; trialName: string | null };
  variable: {
    observationVariableDbId: string;
    observationVariableName: string;
    dataType: DataType;
    units: string | null;
    decimalPlaces: number | null;
  };
  level: string | null;
  /** Whether germplasm names may link to brapi.germplasm's pages. */
  germplasmPages: boolean;
  /** Units in the filtered set; each has at most one cell. */
  unitCount: number;
  /** Numerical: overall and per group. */
  summary: Summary | null;
  groups: {
    key: string;
    label: string;
    summary: Summary | null;
    box: Box<{ observationUnitDbId: string; unit: string | null; germplasm: string | null }> | null;
  }[];
  /** Numerical: the bins, and whether a bin holds a unit of an extreme accession. */
  histogram: (Bin & { highlighted: boolean })[];
  /** Numerical: the top and bottom `n` germplasm by mean (ties included), and how many have no value. */
  extremes: { n: number; top: Extreme[]; bottom: Extreme[]; withoutValue: number } | null;
  /** Ordinal, nominal and code: the count per value, in the scale's order, then values outside it. */
  categories: { value: string; label: string | null; count: number; inScale: boolean }[] | null;
  /** Date: the first, median and last date. */
  dates: { first: string; median: string; last: string } | null;
  /** Numerical with more than one day: the mean per day, per group and per extreme germplasm. */
  overTime: {
    days: string[];
    lines: { key: string; label: string; kind: 'group' | 'germplasm'; values: (number | null)[] }[];
  } | null;
}

const invalid = (path: string, message: string) =>
  new Invalid('The request is not valid.', [{ in: 'query', path, message }]);

export interface DistributionService {
  of(
    actor: Actor,
    trialDbId: string,
    observationVariableDbId: string,
    query: DistributionQuery,
  ): Promise<Distribution>;
}

export function createDistributionService(deps: {
  authz: AuthzService;
  explore: () => ExploreService;
  source: () => ResultsSource;
  variables: () => Promise<Map<string, VariableSummary>>;
  germplasmOn: () => Promise<boolean>;
  puis: PuiReader;
}): DistributionService {
  return {
    async of(actor, trialDbId, observationVariableDbId, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const answer = distribution(
          await select(deps, trialDbId, query),
          observationVariableDbId,
          query,
        );
        if (!answer.extremes) return answer;
        // One lookup for both ends: the top and the bottom may share germplasm when there are few.
        const both = await withPuis(deps.puis, [...answer.extremes.top, ...answer.extremes.bottom]);
        const top = both.slice(0, answer.extremes.top.length);
        const bottom = both.slice(answer.extremes.top.length);
        return { ...answer, extremes: { ...answer.extremes, top, bottom } };
      });
    },
  };
}

function distribution(
  selection: Selection,
  observationVariableDbId: string,
  query: DistributionQuery,
): Distribution {
  const variable = selection.variables.find(
    (candidate) => candidate.observationVariableDbId === observationVariableDbId,
  );
  if (!variable) throw invalid('observationVariableDbId', 'is not a variable of these units');
  const meta = selection.known.get(observationVariableDbId);
  const type = variable.dataType;
  const cells = selection.units.map((row) => ({
    row,
    cell: cellOf(row, variable, query.agg, selection.at),
  }));

  const groupOf = (row: UnitRow) => {
    if (query.by === 'location') {
      const { id, name } = selection.locationOf(row);
      return { key: id ?? '-', label: name ?? id ?? '–' };
    }
    return {
      key: row.unit.studyDbId,
      label: row.study?.studyName ?? row.unit.studyDbId,
    };
  };

  const base = {
    trial: { trialDbId: selection.trial.trialDbId, trialName: selection.trial.trialName },
    variable: {
      ...variable,
      units: meta?.units ?? null,
      decimalPlaces: meta?.decimalPlaces ?? null,
    },
    level: selection.level,
    germplasmPages: selection.germplasmPages,
    unitCount: selection.units.length,
  };
  const none = {
    summary: null,
    groups: [],
    histogram: [],
    extremes: null,
    categories: null,
    dates: null,
    overTime: null,
  };

  if (isCategorical(type)) {
    const scale = meta?.categories ?? [];
    const counts = new Map<string, number>();
    for (const { cell } of cells)
      if (cell && !cell.several) counts.set(cell.value, (counts.get(cell.value) ?? 0) + 1);
    const inScale = scale.map((category) => ({
      ...category,
      count: counts.get(category.value) ?? 0,
      inScale: true,
    }));
    const outside = [...counts]
      .filter(([value]) => !scale.some((category) => category.value === value))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([value, count]) => ({ value, label: null, count, inScale: false }));
    return { ...base, ...none, categories: [...inScale, ...outside] };
  }

  if (type === 'Date') {
    const times = cells
      .map(({ cell }) => (cell ? parseTimestamp(cell.value) : undefined))
      .filter((time): time is number => time !== undefined)
      .sort((a, b) => a - b);
    const dates =
      times.length === 0
        ? null
        : {
            first: dayOf(times[0]!),
            // The lower median: a date that occurs, not the midpoint of two.
            median: dayOf(times[Math.floor((times.length - 1) / 2)]!),
            last: dayOf(times.at(-1)!),
          };
    return { ...base, ...none, dates };
  }

  if (type !== 'Numerical') return { ...base, ...none };

  const counts = (members: readonly { cell: ReturnType<typeof cellOf> }[]) => ({
    missing: members.filter(({ cell }) => cell === null).length,
    notNumeric: members.filter(({ cell }) => cell !== null && cell.number === null).length,
  });
  const numbers = (members: readonly { cell: ReturnType<typeof cellOf> }[]) =>
    members
      .map(({ cell }) => cell?.number)
      .filter((value): value is number => typeof value === 'number');

  // Groups by study or location, in order of first appearance.
  const grouped = new Map<string, { label: string; members: typeof cells }>();
  for (const entry of cells) {
    const { key, label } = groupOf(entry.row);
    let group = grouped.get(key);
    if (!group) grouped.set(key, (group = { label, members: [] }));
    group.members.push(entry);
  }
  const groups = [...grouped].map(([key, { label, members }]) => ({
    key,
    label,
    summary: summarise(numbers(members), counts(members)),
    box: box(
      members
        .filter(({ cell }) => typeof cell?.number === 'number')
        .map(({ row, cell }) => ({
          value: cell!.number!,
          label: {
            observationUnitDbId: row.unit.observationUnitDbId,
            unit: row.unit.observationUnitName,
            germplasm: row.unit.germplasmName,
          },
        })),
    ),
  }));

  // Means per germplasm over its units' cells, across the chosen studies (ADR-0009, section 4).
  const germplasm = germplasmGroups(selection.units).map(({ key, units }) => {
    const values = units
      .map((row) => cellOf(row, variable, query.agg, selection.at)?.number)
      .filter((value): value is number => typeof value === 'number');
    const first = units[0]!.unit;
    return {
      key,
      germplasmDbId: first.germplasmDbId,
      germplasmName: first.germplasmName,
      units: units.length,
      studies: new Set(units.map((row) => row.unit.studyDbId)).size,
      mean:
        values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length,
    };
  });
  const byName = (a: (typeof germplasm)[number], b: (typeof germplasm)[number]) =>
    (a.germplasmName ?? a.key).localeCompare(b.germplasmName ?? b.key) ||
    a.key.localeCompare(b.key);
  const ranked = (order: 'asc' | 'desc'): Extreme[] =>
    extremes(
      germplasm.map((item) => ({ item, value: item.mean })),
      query.n,
      order,
      byName,
    ).map(({ item, value, rank }) => ({
      germplasmDbId: item.germplasmDbId,
      germplasmName: item.germplasmName,
      mean: value,
      rank,
      units: item.units,
      studies: item.studies,
    }));
  const top = ranked('desc');
  const bottom = ranked('asc');

  // The histogram's bins that hold a unit of an extreme accession are highlighted.
  const extremeKeys = new Set(
    [...top, ...bottom].map((entry) => entry.germplasmDbId ?? '').filter((id) => id !== ''),
  );
  const all = numbers(cells);
  const bins = histogram(all);
  const marked = new Set<number>();
  for (const { row, cell } of cells) {
    if (typeof cell?.number !== 'number' || !extremeKeys.has(row.unit.germplasmDbId ?? ''))
      continue;
    const index = bins.findIndex(
      (bin, at) => cell.number! >= bin.from && (cell.number! < bin.to || at === bins.length - 1),
    );
    if (index >= 0) marked.add(index);
  }

  return {
    ...base,
    ...none,
    summary: summarise(all, counts(cells)),
    groups,
    histogram: bins.map((bin, index) => ({ ...bin, highlighted: marked.has(index) })),
    extremes: {
      n: query.n,
      top,
      bottom,
      withoutValue: germplasm.filter((item) => item.mean === null).length,
    },
    overTime: overTime(selection, variable.observationVariableDbId, groupOf, [
      ...top.slice(0, MAX_GERMPLASM_LINES / 2),
      ...bottom.slice(0, MAX_GERMPLASM_LINES / 2),
    ]),
  };
}

/**
 * The variable over time: per day (UTC), the mean of the raw observations of the units in each group, and of each
 * extreme germplasm's units. It reads the series, not the cells, so it is the same whatever the aggregation. `null`
 * with fewer than two days.
 */
function overTime(
  selection: Selection,
  observationVariableDbId: string,
  groupOf: (row: UnitRow) => { key: string; label: string },
  germplasm: readonly Extreme[],
): Distribution['overTime'] {
  const sums = new Map<string, Map<string, { sum: number; count: number }>>();
  const labels = new Map<string, { label: string; kind: 'group' | 'germplasm' }>();
  const chosen = new Map(
    germplasm
      .filter((entry) => entry.germplasmDbId !== null)
      .map((entry) => [entry.germplasmDbId!, entry.germplasmName ?? entry.germplasmDbId!]),
  );
  const days = new Set<string>();
  const add = (line: string, day: string, value: number) => {
    let byDay = sums.get(line);
    if (!byDay) sums.set(line, (byDay = new Map<string, { sum: number; count: number }>()));
    const kept = byDay.get(day) ?? { sum: 0, count: 0 };
    byDay.set(day, { sum: kept.sum + value, count: kept.count + 1 });
  };
  for (const row of selection.units) {
    const points = row.frame.series.get(row.unit.observationUnitDbId)?.get(observationVariableDbId);
    if (!points) continue;
    const group = groupOf(row);
    labels.set(`g:${group.key}`, { label: group.label, kind: 'group' });
    const germplasmDbId = row.unit.germplasmDbId;
    const extreme = germplasmDbId !== null && chosen.has(germplasmDbId);
    if (extreme)
      labels.set(`p:${germplasmDbId}`, { label: chosen.get(germplasmDbId)!, kind: 'germplasm' });
    for (const point of points) {
      const value = parseNumber(point.value);
      if (point.time === null || value === undefined) continue;
      const day = dayOf(point.time);
      days.add(day);
      add(`g:${group.key}`, day, value);
      if (extreme) add(`p:${germplasmDbId}`, day, value);
    }
  }
  if (days.size < 2) return null;
  const sorted = [...days].sort();
  return {
    days: sorted,
    lines: [...labels]
      .filter(([key]) => sums.has(key))
      .map(([key, { label, kind }]) => ({
        key,
        label,
        kind,
        values: sorted.map((day) => {
          const kept = sums.get(key)!.get(day);
          return kept ? kept.sum / kept.count : null;
        }),
      })),
  };
}
