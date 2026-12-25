// "Observations of this germplasm", brapi.phenotyping's section of brapi.germplasm's page (DivPortal ADR-0009,
// section 8): per study, level and variable, the germplasm's units with a value, their time points, and for a numerical
// variable the mean, min and max of the latest value per unit and the mean per day (the line chart). Cold it costs the
// germplasm's units and its observations (`POST search/*` when offered, else the filtered `GET`), page by page; the
// first page of observations says how many there are, and above the view's bound the section says so (409).
import { DomainError, type Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import { asProblem, type BrapiClient } from '@divportal/brapi-client/public';
import type { ExploreService } from '@divportal/brapi-core/public';
import { aggregate } from './aggregate.ts';
import { PERMISSION_READ } from './calls.ts';
import { frameBuilder } from './frame.ts';
import { MAX_CALLS, sizeOf } from './source.ts';
import { dayOf, parseNumber, type DataType } from './values.ts';
import type { VariableSummary } from './variables.ts';

export const GERMPLASM_TOO_LARGE = 'germplasm-observations-too-large';

/** 409: the germplasm has more observations than one view reads. */
export class GermplasmObservationsTooLarge extends DomainError {
  constructor(observations: number, limits: { calls: number; observations: number }) {
    super(
      409,
      'Conflict',
      'This germplasm has more observations than one view reads. Open its studies in the trial results.',
      undefined,
      GERMPLASM_TOO_LARGE,
    );
    this.extensions = { observations, limits };
  }
}

export interface GermplasmObservationRow {
  studyDbId: string;
  studyName: string | null;
  trialDbId: string | null;
  /** The units' own level, or `null` when the server names none. */
  levelName: string | null;
  observationVariableDbId: string;
  observationVariableName: string;
  dataType: DataType;
  units: string | null;
  decimalPlaces: number | null;
  /** Units with a value. */
  observed: number;
  /** Distinct days with a value (observations without a timestamp count as none). */
  days: number;
  /** Numerical only, over the latest value per unit. */
  mean: number | null;
  min: number | null;
  max: number | null;
  /** Numerical only: per day, the mean over the units' values that day, by day. */
  perDay: { day: string; mean: number; units: number }[];
}

export interface GermplasmObservations {
  germplasmDbId: string;
  observations: number;
  rows: GermplasmObservationRow[];
}

export interface GermplasmObservationsService {
  of(actor: Actor, germplasmDbId: string): Promise<GermplasmObservations>;
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

export function createGermplasmObservationsService(deps: {
  authz: AuthzService;
  client: () => BrapiClient;
  explore: () => ExploreService;
  variables: () => Promise<Map<string, VariableSummary>>;
  /** The setting `resultsLimit`: observations per view. */
  resultsLimit: () => Promise<number>;
}): GermplasmObservationsService {
  return {
    async of(actor, germplasmDbId) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const client = deps.client();
        const filter = { germplasmDbIds: [germplasmDbId] };
        const builder = frameBuilder('');
        for await (const page of client.searchPages('observationunits', filter))
          builder.addUnits(page.data);

        const pages = client.searchPages('observations', filter);
        const first = await pages.next();
        if (!first.done) {
          const limit = await deps.resultsLimit();
          const size = sizeOf(first.value, 10_000);
          const calls = builder.build().calls + size.pages;
          if (size.items > limit || calls > MAX_CALLS) {
            await pages.return(undefined);
            throw new GermplasmObservationsTooLarge(size.items, {
              calls: MAX_CALLS,
              observations: limit,
            });
          }
          builder.addObservations(first.value.data);
          for await (const page of { [Symbol.asyncIterator]: () => pages })
            builder.addObservations(page.data);
        }
        const frame = builder.build();
        // A server that ignores the filter must not mix in other germplasm's units.
        const units = frame.units.filter((unit) => unit.germplasmDbId === germplasmDbId);

        const known = await deps.variables();
        type Group = {
          studyDbId: string;
          levelName: string | null;
          variableId: string;
          latest: number[];
          observed: number;
          days: Map<string, number[]>;
          dayCount: Set<string>;
        };
        const groups = new Map<string, Group>();
        let observations = 0;
        for (const unit of units) {
          const levelName = unit.level?.levelName ?? null;
          for (const [variableId, points] of frame.series.get(unit.observationUnitDbId) ?? []) {
            const type = known.get(variableId)?.dataType ?? 'Text';
            const cell = aggregate(points, type, 'last');
            if (!cell) continue;
            observations += points.length;
            const key = JSON.stringify([unit.studyDbId, levelName, variableId]);
            let group = groups.get(key);
            if (!group)
              groups.set(
                key,
                (group = {
                  studyDbId: unit.studyDbId,
                  levelName,
                  variableId,
                  latest: [],
                  observed: 0,
                  days: new Map(),
                  dayCount: new Set(),
                }),
              );
            group.observed += 1;
            if (cell.number !== null) group.latest.push(cell.number);
            // The unit's value on a day: the mean of its values that day.
            const byDay = new Map<string, number[]>();
            for (const point of points) {
              if (point.time === null) continue;
              const day = dayOf(point.time);
              group.dayCount.add(day);
              const number = type === 'Numerical' ? parseNumber(point.value) : undefined;
              if (number === undefined) continue;
              let values = byDay.get(day);
              if (!values) byDay.set(day, (values = []));
              values.push(number);
            }
            for (const [day, values] of byDay) {
              let kept = group.days.get(day);
              if (!kept) group.days.set(day, (kept = []));
              kept.push(mean(values)!);
            }
          }
        }

        const studyIds = [...new Set([...groups.values()].map((group) => group.studyDbId))];
        const studies = new Map(
          await Promise.all(
            studyIds.map(async (id) => [id, await deps.explore().study(id)] as const),
          ),
        );
        const rows = [...groups.values()].map((group): GermplasmObservationRow => {
          const meta = known.get(group.variableId);
          const dataType = meta?.dataType ?? 'Text';
          const numerical = dataType === 'Numerical' && group.latest.length > 0;
          const study = studies.get(group.studyDbId) ?? null;
          return {
            studyDbId: group.studyDbId,
            studyName: study?.studyName ?? null,
            trialDbId: study?.trialDbId ?? null,
            levelName: group.levelName,
            observationVariableDbId: group.variableId,
            observationVariableName:
              meta?.observationVariableName ??
              frame.variables.get(group.variableId) ??
              group.variableId,
            dataType,
            units: meta?.units ?? null,
            decimalPlaces: meta?.decimalPlaces ?? null,
            observed: group.observed,
            days: group.dayCount.size,
            mean: numerical ? mean(group.latest) : null,
            min: numerical ? Math.min(...group.latest) : null,
            max: numerical ? Math.max(...group.latest) : null,
            perDay:
              dataType === 'Numerical'
                ? [...group.days]
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([day, values]) => ({ day, mean: mean(values)!, units: values.length }))
                : [],
          };
        });
        rows.sort(
          (a, b) =>
            (a.studyName ?? a.studyDbId).localeCompare(b.studyName ?? b.studyDbId) ||
            a.observationVariableName.localeCompare(b.observationVariableName) ||
            (a.levelName ?? '').localeCompare(b.levelName ?? ''),
        );
        return { germplasmDbId, observations, rows };
      });
    },
  };
}
