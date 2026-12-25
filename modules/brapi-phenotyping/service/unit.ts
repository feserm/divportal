// The observation unit page (DivPortal ADR-0009, section 6): one unit, its position and level relationships, its
// observations per variable (a time series each), and its germplasm with the PUI. Cold it costs the unit (the
// single-item call, else the filtered list), its observations (`POST search/observations` when offered, else the
// filtered `GET`) and, while brapi.germplasm is on, one search for the germplasm's PUI; warm, nothing.
import { NotFound, type Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import {
  asProblem,
  pointOf,
  readOne,
  type BrapiClient,
  type Point as MapPoint,
} from '@divportal/brapi-client/public';
import type { ExploreService } from '@divportal/brapi-core/public';
import { CALLS, PERMISSION_READ } from './calls.ts';
import { unitOf, type LevelRef } from './frame.ts';
import { parseTimestamp, type DataType } from './values.ts';
import type { VariableSummary } from './variables.ts';

const UNIT_ENTITY = { one: CALLS.unit, list: CALLS.units, key: 'observationUnitDbId' };

export interface UnitObservation {
  observationDbId: string;
  /** ISO 8601 as the server wrote it, or `null`. */
  observationTimeStamp: string | null;
  /** Milliseconds since 1970 when the timestamp parses, for sorting and charts. */
  time: number | null;
  value: string;
  season: string | null;
  collector: string | null;
}

export interface UnitVariable {
  observationVariableDbId: string;
  observationVariableName: string;
  dataType: DataType;
  units: string | null;
  decimalPlaces: number | null;
  /** By time (observations without a timestamp first), then `observationDbId`. */
  observations: UnitObservation[];
}

export interface UnitPage {
  observationUnitDbId: string;
  observationUnitName: string | null;
  observationUnitPUI: string | null;
  study: { studyDbId: string; studyName: string | null } | null;
  trial: { trialDbId: string; trialName: string | null } | null;
  location: { locationDbId: string | null; locationName: string | null } | null;
  /** `germplasmPUI`: the PUI, `null` when the germplasm has none, `undefined` when it could not be asked. */
  germplasm: {
    germplasmDbId: string;
    germplasmName: string | null;
    germplasmPUI?: string | null;
  } | null;
  /** Links to germplasm pages are given only while brapi.germplasm is on. */
  germplasmPages: boolean;
  seedLot: string | null;
  treatments: { factor: string | null; modality: string | null }[];
  position: {
    x: string | null;
    xType: string | null;
    y: string | null;
    yType: string | null;
    entryType: string | null;
    /** `geoCoordinates` as `pointOf` reads them, shown as given (DivPortal corrects no data). */
    point: MapPoint | null;
  };
  /** The unit's own level first, then the others by `levelOrder`, else as given. */
  levels: (LevelRef & { own: boolean })[];
  variables: UnitVariable[];
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== ''
    ? value
    : typeof value === 'number'
      ? String(value)
      : null;

/** The levels of a unit: its own first, then the relationships by `levelOrder` (those without one keep their order). */
export function levelsOf(own: LevelRef | null, relationships: LevelRef[]): UnitPage['levels'] {
  const others = relationships
    .filter(
      (level) =>
        !own || level.levelName !== own.levelName || (level.levelCode ?? null) !== own.levelCode,
    )
    .map((level, index) => ({ level, index }))
    .sort(
      (a, b) =>
        (a.level.levelOrder ?? Infinity) - (b.level.levelOrder ?? Infinity) || a.index - b.index,
    )
    .map(({ level }) => ({ ...level, own: false }));
  return own ? [{ ...own, own: true }, ...others] : others;
}

export interface UnitService {
  one(actor: Actor, observationUnitDbId: string): Promise<UnitPage>;
}

export function createUnitService(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
  explore: () => ExploreService;
  variables: () => Promise<Map<string, VariableSummary>>;
  germplasmOn: () => Promise<boolean>;
  puis: () => Promise<
    ((germplasmDbIds: readonly string[]) => Promise<Map<string, string | null> | undefined>) | null
  >;
}): UnitService {
  return {
    async one(actor, observationUnitDbId) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const raw = record(await readOne(deps.client(), UNIT_ENTITY, observationUnitDbId));
        const unit = raw ? unitOf(raw, text(raw.studyDbId) ?? '') : null;
        if (!raw || !unit) throw new NotFound('The BrAPI server has no such observation unit.');

        const observations: Json[] = [];
        for await (const page of deps
          .client()
          .searchPages('observations', { observationUnitDbIds: [observationUnitDbId] })) {
          for (const item of page.data) {
            const observation = record(item);
            // A server that ignores the filter must not mix in other units' values.
            if (observation && text(observation.observationUnitDbId) === observationUnitDbId)
              observations.push(observation);
          }
        }

        const [variables, study, germplasmPages] = await Promise.all([
          deps.variables(),
          unit.studyDbId ? deps.explore().study(unit.studyDbId) : Promise.resolve(null),
          deps.germplasmOn(),
        ]);
        const trialDbId = study?.trialDbId ?? text(raw.trialDbId);
        const trial = trialDbId ? await deps.explore().trial(trialDbId) : null;

        let germplasm: UnitPage['germplasm'] = null;
        if (unit.germplasmDbId) {
          germplasm = { germplasmDbId: unit.germplasmDbId, germplasmName: unit.germplasmName };
          const puis = germplasmPages ? await deps.puis() : null;
          const found = puis ? await puis([unit.germplasmDbId]) : undefined;
          if (found) germplasm.germplasmPUI = found.get(unit.germplasmDbId) ?? null;
        }

        const byVariable = new Map<string, UnitObservation[]>();
        const names = new Map<string, string | null>();
        for (const observation of observations) {
          const variableId = text(observation.observationVariableDbId);
          const value = typeof observation.value === 'string' ? observation.value : null;
          if (!variableId || value === null || value.trim() === '') continue;
          if (!names.get(variableId))
            names.set(variableId, text(observation.observationVariableName));
          const stamp = text(observation.observationTimeStamp);
          const season = record(observation.season);
          let list = byVariable.get(variableId);
          if (!list) byVariable.set(variableId, (list = []));
          list.push({
            observationDbId: text(observation.observationDbId) ?? '',
            observationTimeStamp: stamp,
            time: parseTimestamp(stamp) ?? null,
            value,
            season: text(season?.seasonName) ?? text(season?.season) ?? text(season?.seasonDbId),
            collector: text(observation.collector),
          });
        }
        const order = (a: UnitObservation, b: UnitObservation) =>
          (a.time ?? -Infinity) - (b.time ?? -Infinity) ||
          (a.observationDbId < b.observationDbId
            ? -1
            : a.observationDbId > b.observationDbId
              ? 1
              : 0);

        const position = record(raw.observationUnitPosition);
        const treatments = Array.isArray(raw.treatments)
          ? raw.treatments.map(record).filter((t): t is Json => t !== null)
          : [];
        return {
          observationUnitDbId,
          observationUnitName: unit.observationUnitName,
          observationUnitPUI: text(raw.observationUnitPUI),
          study: unit.studyDbId
            ? { studyDbId: unit.studyDbId, studyName: study?.studyName ?? text(raw.studyName) }
            : null,
          trial: trialDbId
            ? { trialDbId, trialName: trial?.trialName ?? text(raw.trialName) }
            : null,
          location:
            unit.locationDbId || unit.locationName || study?.locationDbId
              ? {
                  locationDbId: unit.locationDbId ?? study?.locationDbId ?? null,
                  locationName: unit.locationName ?? study?.locationName ?? null,
                }
              : null,
          germplasm,
          germplasmPages,
          seedLot: text(raw.seedLotName) ?? text(raw.seedLotDbId),
          treatments: treatments.map((t) => ({
            factor: text(t.factor),
            modality: text(t.modality),
          })),
          position: {
            x: text(position?.positionCoordinateX),
            xType: text(position?.positionCoordinateXType),
            y: text(position?.positionCoordinateY),
            yType: text(position?.positionCoordinateYType),
            entryType: unit.entryType,
            point: pointOf(position?.geoCoordinates),
          },
          levels: levelsOf(unit.level, unit.relationships),
          variables: [...byVariable]
            .map(([id, list]) => {
              const known = variables.get(id);
              return {
                observationVariableDbId: id,
                observationVariableName: known?.observationVariableName ?? names.get(id) ?? id,
                dataType: known?.dataType ?? 'Text',
                units: known?.units ?? null,
                decimalPlaces: known?.decimalPlaces ?? null,
                observations: list.sort(order),
              };
            })
            .sort((a, b) => a.observationVariableName.localeCompare(b.observationVariableName)),
        };
      });
    },
  };
}
