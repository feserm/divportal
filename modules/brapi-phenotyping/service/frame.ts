// The compact frame of a study (DivPortal ADR-0009, section 2): its units and, per unit and variable, the time series
// of observations. A frame is built page by page from BrAPI objects, so at most one page of raw objects is in memory,
// and only from a complete read: a failure halfway never yields a partial frame.
import { parseTimestamp } from './values.ts';
import type { Point } from './aggregate.ts';

export interface LevelRef {
  levelName: string;
  levelCode: string | null;
  levelOrder: number | null;
  observationUnitDbId: string | null;
}

export interface FrameUnit {
  observationUnitDbId: string;
  observationUnitName: string | null;
  germplasmDbId: string | null;
  germplasmName: string | null;
  studyDbId: string;
  locationDbId: string | null;
  locationName: string | null;
  /** The unit's own level (`observationLevel`), or `null` when the server gives none. */
  level: LevelRef | null;
  /** `observationLevelRelationships`, as given. */
  relationships: LevelRef[];
  entryType: string | null;
  /** The seasons of the unit's observations (`season.seasonDbId`); empty when they name none. */
  seasonDbIds: Set<string>;
}

export interface StudyFrame {
  studyDbId: string;
  units: FrameUnit[];
  /** The variables observed in the study, with the name the observations give. */
  variables: Map<string, string | null>;
  /** Per unit, per variable: the observations. */
  series: Map<string, Map<string, Point[]>>;
  observations: number;
  /** The BrAPI pages the read took (units and observations), for the bound on calls. */
  calls: number;
}

type Json = Record<string, unknown>;

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
const number = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value === 'string' && /^\d+$/.test(value)
      ? Number(value)
      : null;
const record = (value: unknown): Json | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;

function levelOf(raw: unknown): LevelRef | null {
  const level = record(raw);
  const levelName = text(level?.levelName);
  if (!level || !levelName) return null;
  return {
    levelName,
    levelCode: text(level.levelCode),
    levelOrder: number(level.levelOrder),
    observationUnitDbId: text(level.observationUnitDbId),
  };
}

/** A BrAPI `ObservationUnit` as a unit of the frame; `null` without an id. */
export function unitOf(raw: unknown, studyDbId: string): FrameUnit | null {
  const unit = record(raw);
  const id = text(unit?.observationUnitDbId);
  if (!unit || !id) return null;
  const position = record(unit.observationUnitPosition);
  const relationships = Array.isArray(position?.observationLevelRelationships)
    ? position.observationLevelRelationships.map(levelOf).filter((level) => level !== null)
    : [];
  return {
    observationUnitDbId: id,
    observationUnitName: text(unit.observationUnitName),
    germplasmDbId: text(unit.germplasmDbId),
    germplasmName: text(unit.germplasmName),
    studyDbId: text(unit.studyDbId) ?? studyDbId,
    locationDbId: text(unit.locationDbId),
    locationName: text(unit.locationName),
    level: levelOf(position?.observationLevel),
    relationships,
    entryType: text(position?.entryType),
    seasonDbIds: new Set(),
  };
}

/** Builds a frame: `addUnits` for every page of units, then `addObservations` for every page of observations. */
export function frameBuilder(studyDbId: string) {
  const units = new Map<string, FrameUnit>();
  const variables = new Map<string, string | null>();
  const series = new Map<string, Map<string, Point[]>>();
  let observations = 0;
  let calls = 0;

  return {
    addUnits(page: readonly unknown[]) {
      calls += 1;
      for (const raw of page) {
        const unit = unitOf(raw, studyDbId);
        if (unit) units.set(unit.observationUnitDbId, unit);
      }
    },
    addObservations(page: readonly unknown[]) {
      calls += 1;
      for (const raw of page) {
        const observation = record(raw);
        const unitId = text(observation?.observationUnitDbId);
        const variableId = text(observation?.observationVariableDbId);
        if (!observation || !unitId || !variableId) continue;
        const value = typeof observation.value === 'string' ? observation.value : null;
        // An observation without a value is not one (ADR-0009, section 4: missing values are counted per unit).
        if (value === null || value.trim() === '') continue;
        let unit = units.get(unitId);
        if (!unit) {
          // An observation of a unit the unit read did not return: a unit from the observation's own fields.
          unit = unitOf(
            {
              observationUnitDbId: unitId,
              observationUnitName: observation.observationUnitName,
              germplasmDbId: observation.germplasmDbId,
              germplasmName: observation.germplasmName,
              studyDbId: observation.studyDbId,
            },
            studyDbId,
          )!;
          units.set(unitId, unit);
        }
        const seasonDbId = text(record(observation.season)?.seasonDbId);
        if (seasonDbId) unit.seasonDbIds.add(seasonDbId);
        if (!variables.has(variableId) || variables.get(variableId) === null)
          variables.set(variableId, text(observation.observationVariableName));
        let byVariable = series.get(unitId);
        if (!byVariable) series.set(unitId, (byVariable = new Map<string, Point[]>()));
        let points = byVariable.get(variableId);
        if (!points) byVariable.set(variableId, (points = []));
        points.push({
          time: parseTimestamp(text(observation.observationTimeStamp)) ?? null,
          value,
          observationDbId: text(observation.observationDbId) ?? '',
        });
        observations += 1;
      }
    },
    build(): StudyFrame {
      return { studyDbId, units: [...units.values()], variables, series, observations, calls };
    },
  };
}
