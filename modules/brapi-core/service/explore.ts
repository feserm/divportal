// brapi.core's public service (DivPortal ADR-0009, section 1): the trials with their studies, and one study's name,
// location and seasons, for modules that show data of a trial (brapi.phenotyping). It reads the same whole lists as
// the catalogue, through the same memo, so the two modules never read a list in two shapes. It checks no permission:
// the routes of the calling module check their own, and every signed-in user sees all BrAPI data. A failure is a
// `BrapiError`, or `ListTooLarge` above `catalogueLimit`; the caller maps it with `asProblem`.
import type { BrapiClient } from '@divportal/brapi-client/public';
import { CALLS } from './lists.ts';
import type { Reads } from './reads.ts';
import {
  parsePrograms,
  parseSeasons,
  parseStudies,
  parseTrials,
  parseLocations,
  studyRows,
} from './rows.ts';

export interface StudySummary {
  studyDbId: string;
  studyName: string | null;
  trialDbId: string | null;
  locationDbId: string | null;
  locationName: string | null;
  /** Each season's name and year when the server offers `GET seasons`, else its DbId. */
  seasons: { seasonDbId: string; label: string }[];
  startDate: string | null;
}

export interface TrialSummary {
  trialDbId: string;
  trialName: string | null;
  programName: string | null;
  startDate: string | null;
  endDate: string | null;
  /** Its studies, by name (studies without one last), then DbId. */
  studies: StudySummary[];
}

export interface ExploreService {
  /** Every trial with its studies, by name, then DbId. */
  trials(): Promise<TrialSummary[]>;
  /** One trial with its studies; `null` when the server has none with this DbId. */
  trial(trialDbId: string): Promise<TrialSummary | null>;
  /** One study of a trial; `null` when the server has none with this DbId, or it belongs to no trial. */
  study(studyDbId: string): Promise<StudySummary | null>;
}

const byName =
  <T>(name: (item: T) => string | null, id: (item: T) => string) =>
  (a: T, b: T) => {
    const [x, y] = [name(a), name(b)];
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return x.localeCompare(y);
    }
    return id(a).localeCompare(id(b));
  };

export function createExplore(deps: { client: () => BrapiClient; reads: Reads }): ExploreService {
  const { reads } = deps;

  async function all(): Promise<TrialSummary[]> {
    const [trials, programs, studies, locations, seasons] = await Promise.all([
      reads.all(CALLS.trials, 'trials').then(parseTrials),
      reads.all(CALLS.programs, 'programs').then(parsePrograms),
      reads.all(CALLS.studies, 'studies').then(parseStudies),
      reads.all(CALLS.locations, 'locations').then(parseLocations),
      deps
        .client()
        .may(CALLS.seasons)
        .then(async (offered) =>
          offered ? parseSeasons(await reads.all(CALLS.seasons, 'seasons')) : undefined,
        ),
    ]);
    const rows = studyRows({ trials, programs, studies, locations, seasons });
    const ofTrial = new Map<string, StudySummary[]>();
    for (const row of rows) {
      if (!row.trialDbId) continue;
      const list = ofTrial.get(row.trialDbId) ?? [];
      list.push({
        studyDbId: row.studyDbId,
        studyName: row.studyName,
        trialDbId: row.trialDbId,
        locationDbId: row.locationDbId,
        locationName: row.locationName,
        seasons: row.seasons,
        startDate: row.startDate,
      });
      ofTrial.set(row.trialDbId, list);
    }
    const programNames = new Map(programs.map((p) => [p.programDbId, p.programName ?? null]));
    return trials
      .map((t) => ({
        trialDbId: t.trialDbId,
        trialName: t.trialName ?? null,
        programName:
          t.programName ?? (t.programDbId ? (programNames.get(t.programDbId) ?? null) : null),
        startDate: t.startDate ?? null,
        endDate: t.endDate ?? null,
        studies: (ofTrial.get(t.trialDbId) ?? []).sort(
          byName(
            (s) => s.studyName,
            (s) => s.studyDbId,
          ),
        ),
      }))
      .sort(
        byName(
          (t) => t.trialName,
          (t) => t.trialDbId,
        ),
      );
  }

  return {
    trials: all,
    async trial(trialDbId) {
      return (await all()).find((t) => t.trialDbId === trialDbId) ?? null;
    },
    async study(studyDbId) {
      for (const trial of await all()) {
        const found = trial.studies.find((s) => s.studyDbId === studyDbId);
        if (found) return found;
      }
      return null;
    },
  };
}
