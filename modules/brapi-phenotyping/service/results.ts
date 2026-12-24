// The trial results view (DivPortal ADR-0009, section 3): the units (or germplasm) of a trial's studies × its
// variables, one cell per unit and variable from the time series. The studies are chosen before reading; every other
// filter, the aggregation, sorting and paging run on the frames and cost no BrAPI call.
import { Invalid, NotFound, type Actor } from '@divportal/contracts';
import {
  runList,
  type FacetView,
  type ListSpec,
  type SortValue,
} from '@divportal/contracts/catalogue';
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

export interface ResultsQuery {
  studies: readonly string[];
  facets: Readonly<Record<string, readonly string[]>>;
  level?: string | undefined;
  rows: 'units' | 'germplasm';
  agg: Aggregation;
  /** `YYYY-MM-DD`, with `agg` `at` only. */
  at?: string | undefined;
  cols: readonly string[];
  /** `name`, `germplasm`, `study`, or `v.<observationVariableDbId>`. */
  sort: string;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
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
}

const invalid = (path: string, message: string) =>
  new Invalid('The request is not valid.', [{ in: 'query', path, message }]);

/** The units in the view, with the values the facets and sorts need. */
interface UnitRow {
  unit: FrameUnit;
  frame: StudyFrame;
  study: StudySummary | undefined;
}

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

export interface ResultsService {
  view(actor: Actor, trialDbId: string, query: ResultsQuery): Promise<ResultsView>;
}

export function createResultsService(deps: {
  authz: AuthzService;
  explore: () => ExploreService;
  source: () => ResultsSource;
  variables: () => Promise<Map<string, VariableSummary>>;
}): ResultsService {
  return {
    async view(actor, trialDbId, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(() => build(trialDbId, query));
    },
  };

  async function build(trialDbId: string, query: ResultsQuery): Promise<ResultsView> {
    if ((query.agg === 'at') !== (query.at !== undefined))
      throw invalid('at', 'is given with agg=at, and only then');
    const at = query.at === undefined ? undefined : endOfDay(query.at);
    if (at !== undefined && !Number.isFinite(at)) throw invalid('at', 'is not a day');

    const trial = await deps.explore().trial(trialDbId);
    if (!trial) throw new NotFound('The BrAPI server has no such trial.');
    const chosen = choose(trial, query.studies);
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
    if (query.level !== undefined && !levelCounts.has(query.level))
      throw invalid('level', 'is not a level of these units');
    const level = query.level ?? levels[0]?.levelName ?? null;
    const atLevel = all.filter((row) => levelKey(row.unit) === level);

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
          dataType: meta?.dataType ?? 'Text',
        };
      })
      .sort(
        (a, b) =>
          a.observationVariableName.localeCompare(b.observationVariableName) ||
          a.observationVariableDbId.localeCompare(b.observationVariableDbId),
      );
    query.cols.forEach((id, index) => {
      if (!observed.has(id)) throw invalid(`cols.${index}`, 'is not a variable of these units');
    });
    const shown =
      query.cols.length > 0
        ? query.cols.map((id) =>
            variables.find((variable) => variable.observationVariableDbId === id)!,
          )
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

    const cellsOf = (row: UnitRow): Record<string, Cell | null> => {
      const series = row.frame.series.get(row.unit.observationUnitDbId);
      return Object.fromEntries(
        columns.map((column) => [
          column.observationVariableDbId,
          aggregate(
            series?.get(column.observationVariableDbId) ?? [],
            column.dataType,
            query.agg,
            at,
          ),
        ]),
      );
    };

    const days = new Set<string>();
    for (const row of atLevel) {
      const series = row.frame.series.get(row.unit.observationUnitDbId);
      for (const column of columns)
        for (const point of series?.get(column.observationVariableDbId) ?? [])
          if (point.time !== null) days.add(dayOf(point.time));
    }

    const relationshipLevels = [
      ...new Set(atLevel.flatMap((row) => row.unit.relationships.map((r) => r.levelName))),
    ];
    const unitRows = atLevel.map((row) => ({
      row,
      view: {
        key: row.unit.observationUnitDbId,
        name: row.unit.observationUnitName,
        germplasmDbId: row.unit.germplasmDbId,
        germplasmName: row.unit.germplasmName,
        studyDbIds: [row.unit.studyDbId],
        levels: Object.fromEntries(row.unit.relationships.map((r) => [r.levelName, r.levelCode])),
        units: 1,
        cells: cellsOf(row),
      } satisfies ResultRow,
    }));

    const label = (map: Map<string, string>) => (value: string) => map.get(value) ?? value;
    const locationNames = new Map<string, string>();
    const seasonNames = new Map<string, string>();
    for (const row of atLevel) {
      const id = row.unit.locationDbId ?? row.study?.locationDbId;
      const name = row.unit.locationName ?? row.study?.locationName;
      if (id && name) locationNames.set(id, name);
      for (const season of row.study?.seasons ?? [])
        seasonNames.set(season.seasonDbId, season.label);
    }

    type Entry = (typeof unitRows)[number];
    const sortCell = (entry: { view: ResultRow }, id: string): SortValue => {
      const cell = entry.view.cells[id];
      const column = columns.find((c) => c.observationVariableDbId === id)!;
      const categories = known.get(id)?.categories ?? [];
      return cell ? sortValueOf(column.dataType, cell.value, cell.number, categories) : null;
    };
    const variableSorts = Object.fromEntries(
      columns.map((c) => [
        `v.${c.observationVariableDbId}`,
        (entry: { view: ResultRow }) => sortCell(entry, c.observationVariableDbId),
      ]),
    );

    if (query.rows === 'units') {
      const spec: ListSpec<Entry> = {
        facets: [
          {
            id: 'location',
            values: (e) => [e.row.unit.locationDbId ?? e.row.study?.locationDbId],
            label: label(locationNames),
          },
          { id: 'season', values: (e) => seasonsOf(e.row), label: label(seasonNames) },
        ],
        text: () => [],
        sorts: {
          name: (e) => e.view.name,
          germplasm: (e) => e.view.germplasmName,
          study: (e) => e.row.study?.studyName,
          ...variableSorts,
        },
        key: (e) => e.view.key,
      };
      const result = runList(unitRows, spec, { ...query, q: undefined });
      return {
        trial: { trialDbId: trial.trialDbId, trialName: trial.trialName },
        studies: trial.studies.map((study) => ({
          studyDbId: study.studyDbId,
          studyName: study.studyName,
          locationName: study.locationName,
          chosen: studyOf.has(study.studyDbId),
        })),
        levels,
        level,
        relationshipLevels,
        variables,
        columns,
        rows: result.rows.map((entry) => entry.view),
        total: result.total,
        facets: result.facets,
        days: [...days].sort(),
        observations: frames.reduce((sum, frame) => sum + frame.observations, 0),
      };
    }

    // One row per germplasm: the mean of its units' cells (ADR-0009, section 4), after the facets.
    const facetsOnly: ListSpec<Entry> = {
      facets: [
        {
          id: 'location',
          values: (e) => [e.row.unit.locationDbId ?? e.row.study?.locationDbId],
          label: label(locationNames),
        },
        { id: 'season', values: (e) => seasonsOf(e.row), label: label(seasonNames) },
      ],
      text: () => [],
      sorts: {},
      key: (e) => e.view.key,
    };
    const filtered = runList(unitRows, facetsOnly, {
      ...query,
      q: undefined,
      sort: '',
      page: 0,
      pageSize: unitRows.length,
    });
    const groups = new Map<string, Entry[]>();
    for (const entry of filtered.matching) {
      // A unit without germplasm is a group of its own.
      const key = entry.row.unit.germplasmDbId ?? `unit:${entry.view.key}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = []));
      group.push(entry);
    }
    const germplasmRows = [...groups].map(([key, entries]) => {
      const cells: Record<string, Cell | null> = {};
      for (const column of columns) {
        const present = entries
          .map((entry) => entry.view.cells[column.observationVariableDbId])
          .filter((cell): cell is Cell => cell !== null && cell !== undefined);
        cells[column.observationVariableDbId] = meanCell(present, column.dataType);
      }
      const first = entries[0]!.view;
      return {
        view: {
          key,
          name: first.germplasmName ?? first.name,
          germplasmDbId: first.germplasmDbId,
          germplasmName: first.germplasmName,
          studyDbIds: [...new Set(entries.flatMap((entry) => entry.view.studyDbIds))],
          levels: {},
          units: entries.length,
          cells,
        } satisfies ResultRow,
      };
    });
    const result = runList(
      germplasmRows,
      {
        facets: [],
        text: () => [],
        sorts: {
          name: (e) => e.view.name,
          germplasm: (e) => e.view.name,
          study: () => null,
          ...variableSorts,
        },
        key: (e) => e.view.key,
      },
      { ...query, q: undefined, facets: {} },
    );
    return {
      trial: { trialDbId: trial.trialDbId, trialName: trial.trialName },
      studies: trial.studies.map((study) => ({
        studyDbId: study.studyDbId,
        studyName: study.studyName,
        locationName: study.locationName,
        chosen: studyOf.has(study.studyDbId),
      })),
      levels,
      level,
      relationshipLevels: [],
      variables,
      columns,
      rows: result.rows.map((entry) => entry.view),
      total: result.total,
      facets: filtered.facets,
      days: [...days].sort(),
      observations: frames.reduce((sum, frame) => sum + frame.observations, 0),
    };
  }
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
