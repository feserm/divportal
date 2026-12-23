// The four lists of brapi.core (DivPortal ADR-0005, section 2): each reads its whole entity list and the lists it
// joins, then filters, counts, sorts and pages here. A list's cost on a cold cache is one call per list read (per
// 1,000 rows); then nothing until brapi.client's cache expires.
import type { Actor } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { AuthzService } from '@divportal/core-authz/public';
import type { BrapiClient } from '@divportal/brapi-client/public';
import { runList, type ListQuery, type ListResult } from '@divportal/contracts/catalogue';
import { asProblem } from '@divportal/brapi-client/public';
import type { Reads } from './reads.ts';
import {
  locationRows,
  locationSpec,
  parseLocations,
  parsePrograms,
  parseSeasons,
  parseStudies,
  parseTrials,
  programRows,
  programSpec,
  studyRows,
  studySpec,
  trialRows,
  trialSpec,
  type LocationRow,
  type ProgramRow,
  type StudyRow,
  type TrialRow,
} from './rows.ts';

export const PERMISSION_READ = 'brapi.core.read';

export const CALLS = {
  programs: { service: 'programs', method: 'GET' },
  trials: { service: 'trials', method: 'GET' },
  studies: { service: 'studies', method: 'GET' },
  locations: { service: 'locations', method: 'GET' },
  studyTypes: { service: 'studytypes', method: 'GET' },
  seasons: { service: 'seasons', method: 'GET' },
} as const satisfies Record<string, BrapiCall>;

export interface ListsService {
  programs(actor: Actor, query: ListQuery): Promise<ListResult<ProgramRow>>;
  trials(actor: Actor, query: ListQuery): Promise<ListResult<TrialRow>>;
  /** `seasons`: whether the list has a season facet (the server offers `GET seasons`). */
  studies(actor: Actor, query: ListQuery): Promise<ListResult<StudyRow> & { seasons: boolean }>;
  /** `map`: every matching location with coordinates, and how many have none (ADR-0005, section 7). */
  locations(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<LocationRow> & { map: LocationMap }>;
}

export interface LocationMap {
  points: { locationDbId: string; name: string; latitude: number; longitude: number }[];
  withoutCoordinates: number;
}

/** The points of the map: the matching locations that have coordinates, named as the table names them. */
export function locationMap(rows: readonly LocationRow[]): LocationMap {
  const points: LocationMap['points'] = [];
  for (const row of rows) {
    if (!row.coordinates) continue;
    points.push({
      locationDbId: row.locationDbId,
      name: row.locationName ?? row.locationDbId,
      ...row.coordinates,
    });
  }
  return { points, withoutCoordinates: rows.length - points.length };
}

export function createLists(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
  reads: Reads;
}): ListsService {
  const { reads } = deps;
  const programs = async () => parsePrograms(await reads.all(CALLS.programs, 'programs'));
  const trials = async () => parseTrials(await reads.all(CALLS.trials, 'trials'));
  const studies = async () => parseStudies(await reads.all(CALLS.studies, 'studies'));
  const locations = async () => parseLocations(await reads.all(CALLS.locations, 'locations'));
  /** `undefined` when the server does not offer `GET seasons`: the season facet hides. */
  const seasons = async () =>
    (await deps.client().may(CALLS.seasons))
      ? parseSeasons(await reads.all(CALLS.seasons, 'seasons'))
      : undefined;

  return {
    async programs(actor, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => runList(programRows(await programs()), programSpec, query));
    },

    async trials(actor, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const [t, p, s, l] = await Promise.all([trials(), programs(), studies(), locations()]);
        const refs = { trials: t, programs: p, studies: s, locations: l };
        return runList(trialRows(refs), trialSpec(refs), query);
      });
    },

    async studies(actor, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const [s, t, p, l, se] = await Promise.all([
          studies(),
          trials(),
          programs(),
          locations(),
          seasons(),
        ]);
        const refs = { studies: s, trials: t, programs: p, locations: l, seasons: se };
        const rows = studyRows(refs);
        return { ...runList(rows, studySpec(refs, rows), query), seasons: se !== undefined };
      });
    },

    async locations(actor, query) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const [l, s] = await Promise.all([locations(), studies()]);
        const rows = locationRows({ locations: l, studies: s });
        const result = runList(rows, locationSpec(rows), query);
        return { ...result, map: locationMap(result.matching) };
      });
    },
  };
}
