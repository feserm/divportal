// The trial results view (DivPortal ADR-0009, section 3): the units (or germplasm) of a trial's studies × its
// variables, one cell per unit and variable from the time series. The studies are chosen before reading; every other
// filter, the aggregation, sorting and paging run on the frames and cost no BrAPI call.
import { MAX_SELECTION, withPuis, type PuiReader } from './puis.ts';
import { Invalid, NotFound, type Actor } from '@divportal/contracts';
import { runList, type FacetView, type SortValue } from '@divportal/contracts/catalogue';
import type { AuthzService } from '@divportal/core-authz/public';
import { asProblem } from '@divportal/brapi-client/public';
import type { ExploreService, StudySummary, TrialSummary } from '@divportal/brapi-core/public';
import { aggregate, fitsType, type Aggregation, type Cell } from './aggregate.ts';
import { PERMISSION_READ } from './calls.ts';
import type { FrameUnit, StudyFrame } from './frame.ts';
import { MAX_STUDIES, TooManyStudies, type ResultsSource } from './source.ts';
import { dayOf, sortValueOf, type DataType } from './values.ts';
import type { VariableSummary } from './variables.ts';

/** The variables shown when the address names none: the first by name. */
export const DEFAULT_COLUMNS = 12;
/** The level key of units whose server gives no `observationLevel`. */
export const NO_LEVEL = '-';
const MS_PER_DAY = 86_400_000;

export const RESULT_FACETS = ['location', 'season'] as const;

export interface ResultsQuery extends ViewFilters {
  rows: 'units' | 'germplasm';
  cols: readonly string[];
  /** `name`, `germplasm`, `study`, or `v.<observationVariableDbId>`. */
  sort: string;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
  /** `all`: answer the germplasm of every matching row too, for "select all" (at most `MAX_SELECTION`). */
  keys?: 'all';
}

/** A germplasm as selection takes it (ADR-0009, section 7). */
export interface SelectionKey {
  germplasmDbId: string;
  germplasmName: string | null;
  /** `null`: the germplasm has none; undefined: it could not be asked. */
  germplasmPUI?: string | null;
}

export interface Column {
  observationVariableDbId: string;
  observationVariableName: string;
  dataType: DataType;
  units: string | null;
  /** The aggregation did not fit the type and `last` was used instead. */
  fellBack: boolean;
}

export interface ResultRow {
  /** The unit's DbId, or the germplasm's for `rows=germplasm`. */
  key: string;
  name: string | null;
  germplasmDbId: string | null;
  germplasmName: string | null;
  /** `null`: the germplasm has none; undefined: it could not be asked. */
  germplasmPUI?: string | null;
  /** For units: the unit's study; for germplasm: the studies of its units. */
  studyDbIds: string[];
  /** For units: the unit's level relationships (rep, block, plot …) by name. */
  levels: Record<string, string | null>;
  /** For germplasm: how many units the row is the mean of. */
  units: number;
  /** By `observationVariableDbId`; `null` when there is no value. */
  cells: Record<string, Cell | null>;
}

export interface ResultsView {
  trial: { trialDbId: string; trialName: string | null };
  /** Every study of the trial, and whether the view shows it. */
  studies: (Pick<StudySummary, 'studyDbId' | 'studyName' | 'locationName'> & { chosen: boolean })[];
  /** The levels of the units, with their unit counts; one is shown. */
  levels: { levelName: string; units: number }[];
  level: string | null;
  /** The relationship levels of the shown units (columns before the variables). */
  relationshipLevels: string[];
  /** Every variable observed in the chosen studies; `cols` picks the shown ones. */
  variables: Pick<Column, 'observationVariableDbId' | 'observationVariableName' | 'dataType'>[];
  columns: Column[];
  rows: ResultRow[];
  total: number;
  facets: FacetView[];
  /** The days with observations of the shown variables, for `agg=at`. */
  days: string[];
  observations: number;
  /** Whether germplasm names may link to brapi.germplasm's pages. */
  germplasmPages: boolean;
  /** With `keys=all`: the germplasm of every matching row, at most `MAX_SELECTION`, and how many there are. */
  keys?: { items: SelectionKey[]; total: number };
}

const invalid = (path: string, message: string) =>
  new Invalid('The request is not valid.', [{ in: 'query', path, message }]);

function levelKey(unit: FrameUnit): string {
  return unit.level?.levelName ?? NO_LEVEL;
}

function seasonsOf(row: UnitRow): string[] {
  if (row.unit.seasonDbIds.size > 0) return [...row.unit.seasonDbIds];
  return row.study?.seasons.map((season) => season.seasonDbId) ?? [];
}

function choose(trial: TrialSummary, wanted: readonly string[]): StudySummary[] {
  if (wanted.length > MAX_STUDIES) throw new TooManyStudies();
  if (wanted.length === 0) {
    if (trial.studies.length > MAX_STUDIES) throw new TooManyStudies();
    return trial.studies;
  }
  const byId = new Map(trial.studies.map((study) => [study.studyDbId, study]));
  return wanted.map((id, index) => {
    const study = byId.get(id);
    if (!study) throw invalid(`f.study.${index}`, 'is not a study of this trial');
    return study;
  });
}

/** The end of day `at` (exclusive), in milliseconds. */
function endOfDay(at: string): number {
  return Date.parse(`${at}T00:00:00Z`) + MS_PER_DAY;
}

/** The filters every view of a trial's results shares (the table, a variable's distribution). */
export interface ViewFilters {
  studies: readonly string[];
  facets: Readonly<Record<string, readonly string[]>>;
  level?: string | undefined;
  agg: Aggregation;
  /** `YYYY-MM-DD`, with `agg` `at` only. */
  at?: string | undefined;
}

/** A unit of the filtered set, with its study. */
export interface UnitRow {
  unit: FrameUnit;
  frame: StudyFrame;
  study: StudySummary | undefined;
}

/** The units of a trial's chosen studies at one level, after the facets: what every view of the results starts from. */
export interface Selection {
  trial: TrialSummary;
  studies: ResultsView['studies'];
  frames: StudyFrame[];
  known: Map<string, VariableSummary>;
  levels: ResultsView['levels'];
  level: string | null;
  /** The units after the facets. */
  units: UnitRow[];
  facets: FacetView[];
  /** Every variable observed at the level, by name. */
  variables: ResultsView['variables'];
  /** The end of the `at` day, exclusive, for `aggregate`. */
  at: number | undefined;
  locationOf: (row: UnitRow) => { id: string | null; name: string | null };
  observations: number;
  /** Whether brapi.germplasm is on, so germplasm names may link to its pages. */
  germplasmPages: boolean;
}

/** Reads the chosen studies (the only BrAPI reads) and applies the level and the facets to their frames. */
export async function select(
  deps: {
    explore: () => ExploreService;
    source: () => ResultsSource;
    variables: () => Promise<Map<string, VariableSummary>>;
    germplasmOn: () => Promise<boolean>;
  },
  trialDbId: string,
  filters: ViewFilters,
): Promise<Selection> {
  if ((filters.agg === 'at') !== (filters.at !== undefined))
    throw invalid('at', 'is given with agg=at, and only then');
  const at = filters.at === undefined ? undefined : endOfDay(filters.at);
  if (at !== undefined && !Number.isFinite(at)) throw invalid('at', 'is not a day');

  const trial = await deps.explore().trial(trialDbId);
  if (!trial) throw new NotFound('The BrAPI server has no such trial.');
  const chosen = choose(trial, filters.studies);
  const frames = await deps.source().frames(chosen.map((study) => study.studyDbId));
  const known = await deps.variables();

  const studyOf = new Map(chosen.map((study) => [study.studyDbId, study]));
  const all: UnitRow[] = frames.flatMap((frame) =>
    frame.units.map((unit) => ({ unit, frame, study: studyOf.get(frame.studyDbId) })),
  );

  // One level at a time: units of two levels are never mixed in one table.
  const levelCounts = new Map<string, number>();
  for (const row of all)
    levelCounts.set(levelKey(row.unit), (levelCounts.get(levelKey(row.unit)) ?? 0) + 1);
  const levels = [...levelCounts]
    .map(([levelName, units]) => ({ levelName, units }))
    .sort((a, b) => b.units - a.units || a.levelName.localeCompare(b.levelName));
  if (filters.level !== undefined && !levelCounts.has(filters.level))
    throw invalid('level', 'is not a level of these units');
  const level = filters.level ?? levels[0]?.levelName ?? null;
  const atLevel = all.filter((row) => levelKey(row.unit) === level);

  const locationOf = (row: UnitRow) => ({
    id: row.unit.locationDbId ?? row.study?.locationDbId ?? null,
    name: row.unit.locationName ?? row.study?.locationName ?? null,
  });
  const locationNames = new Map<string, string>();
  const seasonNames = new Map<string, string>();
  for (const row of atLevel) {
    const { id, name } = locationOf(row);
    if (id && name) locationNames.set(id, name);
    for (const season of row.study?.seasons ?? []) seasonNames.set(season.seasonDbId, season.label);
  }
  const label = (map: Map<string, string>) => (value: string) => map.get(value) ?? value;
  const filtered = runList(
    atLevel,
    {
      facets: [
        { id: 'location', values: (row) => [locationOf(row).id], label: label(locationNames) },
        { id: 'season', values: seasonsOf, label: label(seasonNames) },
      ],
      text: () => [],
      sorts: {},
      key: (row) => row.unit.observationUnitDbId,
    },
    {
      facets: filters.facets,
      sort: '',
      dir: 'asc',
      page: 0,
      pageSize: Math.max(1, atLevel.length),
    },
  );

  // The variables observed at this level, by name.
  const observed = new Map<string, string | null>();
  for (const row of atLevel)
    for (const id of row.frame.series.get(row.unit.observationUnitDbId)?.keys() ?? [])
      if (!observed.has(id)) observed.set(id, row.frame.variables.get(id) ?? null);
  const variables = [...observed]
    .map(([id, name]) => {
      const meta = known.get(id);
      return {
        observationVariableDbId: id,
        observationVariableName: meta?.observationVariableName ?? name ?? id,
        dataType: meta?.dataType ?? ('Text' as const),
      };
    })
    .sort(
      (a, b) =>
        a.observationVariableName.localeCompare(b.observationVariableName) ||
        a.observationVariableDbId.localeCompare(b.observationVariableDbId),
    );

  return {
    trial,
    studies: trial.studies.map((study) => ({
      studyDbId: study.studyDbId,
      studyName: study.studyName,
      locationName: study.locationName,
      chosen: studyOf.has(study.studyDbId),
    })),
    frames,
    known,
    levels,
    level,
    units: filtered.matching,
    facets: filtered.facets,
    variables,
    at,
    locationOf,
    observations: frames.reduce((sum, frame) => sum + frame.observations, 0),
    germplasmPages: await deps.germplasmOn(),
  };
}

/** The cell of a unit for a variable under the view's aggregation. */
export function cellOf(
  row: UnitRow,
  variable: { observationVariableDbId: string; dataType: DataType },
  agg: Aggregation,
  at: number | undefined,
): Cell | null {
  const series = row.frame.series.get(row.unit.observationUnitDbId);
  return aggregate(series?.get(variable.observationVariableDbId) ?? [], variable.dataType, agg, at);
}

export interface ResultsService {
  view(actor: Actor, trialDbId: string, query: ResultsQuery): Promise<ResultsView>;
}

export function createResultsService(deps: {
  authz: AuthzService;
  explore: () => ExploreService;
  source: () => ResultsSource;
  variables: () => Promise<Map<string, VariableSummary>>;
  germplasmOn: () => Promise<boolean>;
  puis: PuiReader;
}): ResultsService {
  return {
    async view(actor, trialDbId, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const selection = await select(deps, trialDbId, query);
        const view = build(selection, query);
        if (query.keys !== 'all') return { ...view, rows: await withPuis(deps.puis, view.rows) };
        const all = keysOf(selection.units);
        const [rows, items] = await Promise.all([
          withPuis(deps.puis, view.rows),
          withPuis(deps.puis, all.slice(0, MAX_SELECTION)),
        ]);
        return { ...view, rows, keys: { items, total: all.length } };
      });
    },
  };
}

/** The germplasm of `units`, each once, in order of first appearance. */
export function keysOf(units: readonly UnitRow[]): SelectionKey[] {
  const seen = new Map<string, SelectionKey>();
  for (const row of units) {
    const id = row.unit.germplasmDbId;
    if (id && !seen.has(id))
      seen.set(id, { germplasmDbId: id, germplasmName: row.unit.germplasmName });
  }
  return [...seen.values()];
}

function build(selection: Selection, query: ResultsQuery): ResultsView {
  const { known, variables, at } = selection;
  const observed = new Set(variables.map((variable) => variable.observationVariableDbId));
  query.cols.forEach((id, index) => {
    if (!observed.has(id)) throw invalid(`cols.${index}`, 'is not a variable of these units');
  });
  const shown =
    query.cols.length > 0
      ? query.cols.map((id) => variables.find((v) => v.observationVariableDbId === id)!)
      : variables.slice(0, DEFAULT_COLUMNS);
  const columns: Column[] = shown.map((variable) => ({
    ...variable,
    units: known.get(variable.observationVariableDbId)?.units ?? null,
    fellBack: !fitsType(query.agg, variable.dataType),
  }));
  if (
    query.sort.startsWith('v.') &&
    !columns.some((c) => `v.${c.observationVariableDbId}` === query.sort)
  )
    throw invalid('sort', 'is not a shown variable');

  const days = new Set<string>();
  for (const row of selection.units) {
    const series = row.frame.series.get(row.unit.observationUnitDbId);
    for (const column of columns)
      for (const point of series?.get(column.observationVariableDbId) ?? [])
        if (point.time !== null) days.add(dayOf(point.time));
  }

  type Entry = { row: UnitRow | null; view: ResultRow };
  const unitRows: Entry[] = selection.units.map((row) => ({
    row,
    view: {
      key: row.unit.observationUnitDbId,
      name: row.unit.observationUnitName,
      germplasmDbId: row.unit.germplasmDbId,
      germplasmName: row.unit.germplasmName,
      studyDbIds: [row.unit.studyDbId],
      levels: Object.fromEntries(row.unit.relationships.map((r) => [r.levelName, r.levelCode])),
      units: 1,
      cells: Object.fromEntries(
        columns.map((column) => [
          column.observationVariableDbId,
          cellOf(row, column, query.agg, at),
        ]),
      ),
    },
  }));

  // By unit, so that grouping 10,000 units by germplasm stays linear.
  const entryOf = new Map(unitRows.map((entry) => [entry.row!, entry]));
  const variableSorts = Object.fromEntries(
    columns.map((column) => [
      `v.${column.observationVariableDbId}`,
      (entry: Entry): SortValue => {
        const cell = entry.view.cells[column.observationVariableDbId];
        const categories = known.get(column.observationVariableDbId)?.categories ?? [];
        return cell ? sortValueOf(column.dataType, cell.value, cell.number, categories) : null;
      },
    ]),
  );

  const rows =
    query.rows === 'units'
      ? unitRows
      : germplasmGroups(selection.units).map(({ key, units }) => {
          const entries = units.map((row) => entryOf.get(row)!);
          const first = entries[0]!.view;
          return {
            row: null,
            view: {
              key,
              name: first.germplasmName ?? first.name,
              germplasmDbId: first.germplasmDbId,
              germplasmName: first.germplasmName,
              studyDbIds: [...new Set(entries.flatMap((entry) => entry.view.studyDbIds))],
              levels: {},
              units: entries.length,
              cells: Object.fromEntries(
                columns.map((column) => [
                  column.observationVariableDbId,
                  meanCell(
                    entries
                      .map((entry) => entry.view.cells[column.observationVariableDbId])
                      .filter((cell): cell is Cell => cell !== null && cell !== undefined),
                    column.dataType,
                  ),
                ]),
              ),
            },
          };
        });
  const result = runList(
    rows,
    {
      facets: [],
      text: () => [],
      sorts: {
        name: (entry) => entry.view.name,
        germplasm: (entry) => entry.view.germplasmName,
        study: (entry) => entry.row?.study?.studyName,
        ...variableSorts,
      },
      key: (entry) => entry.view.key,
    },
    { ...query, q: undefined, facets: {} },
  );
  return {
    trial: { trialDbId: selection.trial.trialDbId, trialName: selection.trial.trialName },
    studies: selection.studies,
    levels: selection.levels,
    level: selection.level,
    relationshipLevels:
      query.rows === 'units'
        ? [
            ...new Set(
              selection.units.flatMap((row) => row.unit.relationships.map((r) => r.levelName)),
            ),
          ]
        : [],
    variables,
    columns,
    rows: result.rows.map((entry) => entry.view),
    total: result.total,
    facets: selection.facets,
    days: [...days].sort(),
    observations: selection.observations,
    germplasmPages: selection.germplasmPages,
  };
}

/** The units of each germplasm, in order of first appearance; a unit without germplasm is a group of its own. */
export function germplasmGroups(units: readonly UnitRow[]): { key: string; units: UnitRow[] }[] {
  const groups = new Map<string, UnitRow[]>();
  for (const row of units) {
    const key = row.unit.germplasmDbId ?? `unit:${row.unit.observationUnitDbId}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = []));
    group.push(row);
  }
  return [...groups].map(([key, members]) => ({ key, units: members }));
}

/**
 * The cell of a germplasm from its units' cells: the mean of the numbers for a numerical variable; else the value when
 * all units agree, and `several` without a value when they do not. `points` is the number of units with a value.
 */
export function meanCell(cells: readonly Cell[], type: DataType): Cell | null {
  if (cells.length === 0) return null;
  if (type === 'Numerical') {
    const numbers = cells.map((cell) => cell.number).filter((n): n is number => n !== null);
    if (numbers.length === 0)
      return {
        value: cells[0]!.value,
        number: null,
        points: cells.length,
        several: cells.length > 1,
      };
    const value = numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
    return { value: String(value), number: value, points: numbers.length, several: false };
  }
  const values = new Set(cells.map((cell) => cell.value));
  return values.size === 1
    ? { value: cells[0]!.value, number: null, points: cells.length, several: false }
    : { value: '', number: null, points: cells.length, several: true };
}
