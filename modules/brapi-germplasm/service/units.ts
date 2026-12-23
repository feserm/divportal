// What observation units tell about where a germplasm was grown, and what a study grew (DivPortal ADR-0006,
// sections 4 and 7). Units are read with one filter (`germplasmDbId` or `studyDbId`), at most `UNIT_PAGES` pages, and
// deduplicated here: never one call per study or per germplasm. Names come from the units themselves.
import { z } from 'zod';
import { text } from './rows.ts';

/** The most pages of units one section reads (pages of up to 1,000). */
export const UNIT_PAGES = 5;

const unitSchema = z.object({
  studyDbId: text,
  studyName: text,
  trialName: text,
  locationName: text,
  germplasmDbId: text,
  germplasmName: text,
});

export interface StudyOfGermplasm {
  studyDbId: string;
  studyName: string | null;
  trialName: string | null;
  locationName: string | null;
  /** The units of this germplasm in the study. */
  units: number;
}

export interface Deduplicated<Row> {
  rows: Row[];
  /** Units without the identifier (no study, or no germplasm). */
  without: number;
}

const byName = <Row>(name: (row: Row) => string | null, id: (row: Row) => string) => {
  return (a: Row, b: Row) => {
    const [x, y] = [name(a), name(b)];
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return x.localeCompare(y);
    }
    return id(a).localeCompare(id(b));
  };
};

/**
 * The studies of a germplasm's units, one row per `studyDbId`: the first non-empty name, trial and location its units
 * give, and how many units it has. Sorted by name (studies without one last), then by DbId.
 */
export function studiesOfUnits(units: readonly unknown[]): Deduplicated<StudyOfGermplasm> {
  const studies = new Map<string, StudyOfGermplasm>();
  let without = 0;
  for (const raw of units) {
    const unit = unitSchema.safeParse(raw).data;
    if (!unit?.studyDbId) {
      without += 1;
      continue;
    }
    const row = studies.get(unit.studyDbId) ?? {
      studyDbId: unit.studyDbId,
      studyName: null,
      trialName: null,
      locationName: null,
      units: 0,
    };
    row.studyName ??= unit.studyName;
    row.trialName ??= unit.trialName;
    row.locationName ??= unit.locationName;
    row.units += 1;
    studies.set(unit.studyDbId, row);
  }
  return {
    rows: [...studies.values()].sort(
      byName(
        (row) => row.studyName,
        (row) => row.studyDbId,
      ),
    ),
    without,
  };
}

export interface GermplasmOfStudy {
  germplasmDbId: string;
  germplasmName: string | null;
  /** Filled from a germplasm search when the server offers it; `null` otherwise. */
  germplasmPUI: string | null;
  units: number;
}

/** The germplasm of a study's units, one row per `germplasmDbId`, sorted by name, then by DbId. */
export function germplasmOfUnits(units: readonly unknown[]): Deduplicated<GermplasmOfStudy> {
  const found = new Map<string, GermplasmOfStudy>();
  let without = 0;
  for (const raw of units) {
    const unit = unitSchema.safeParse(raw).data;
    if (!unit?.germplasmDbId) {
      without += 1;
      continue;
    }
    const row = found.get(unit.germplasmDbId) ?? {
      germplasmDbId: unit.germplasmDbId,
      germplasmName: null,
      germplasmPUI: null,
      units: 0,
    };
    row.germplasmName ??= unit.germplasmName;
    row.units += 1;
    found.set(unit.germplasmDbId, row);
  }
  return {
    rows: [...found.values()].sort(
      byName(
        (row) => row.germplasmName,
        (row) => row.germplasmDbId,
      ),
    ),
    without,
  };
}
