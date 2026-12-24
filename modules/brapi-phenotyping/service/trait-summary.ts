// "Trait summary", brapi.phenotyping's section of brapi.core's study page (DivPortal ADR-0009, section 8): per
// variable observed in the study, the units with a value and, for a numerical one, its summary statistics, with the
// aggregation `last`. It reads the study's frame, the same one the trial results read.
import { NotFound, type Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import { asProblem } from '@divportal/brapi-client/public';
import type { ExploreService } from '@divportal/brapi-core/public';
import { aggregate } from './aggregate.ts';
import { PERMISSION_READ } from './calls.ts';
import type { ResultsSource } from './source.ts';
import { summarise, type Summary } from './statistics.ts';
import type { DataType } from './values.ts';
import type { VariableSummary } from './variables.ts';

export interface TraitSummary {
  studyDbId: string;
  trialDbId: string | null;
  variables: {
    observationVariableDbId: string;
    observationVariableName: string;
    dataType: DataType;
    units: string | null;
    /** Units with a value. */
    observed: number;
    /** Numerical only. */
    summary: Summary | null;
  }[];
}

export interface TraitSummaryService {
  of(actor: Actor, studyDbId: string): Promise<TraitSummary>;
}

export function createTraitSummaryService(deps: {
  authz: AuthzService;
  explore: () => ExploreService;
  source: () => ResultsSource;
  variables: () => Promise<Map<string, VariableSummary>>;
}): TraitSummaryService {
  return {
    async of(actor, studyDbId) {
      await deps.authz.require(actor, PERMISSION_READ);
      return asProblem(async () => {
        const study = await deps.explore().study(studyDbId);
        if (!study) throw new NotFound('The BrAPI server has no such study.');
        const [frame] = await deps.source().frames([studyDbId]);
        const known = await deps.variables();
        const cells = new Map<
          string,
          { observed: number; numbers: number[]; notNumeric: number }
        >();
        for (const unit of frame!.units) {
          for (const [id, points] of frame!.series.get(unit.observationUnitDbId) ?? []) {
            const type = known.get(id)?.dataType ?? 'Text';
            const cell = aggregate(points, type, 'last');
            if (!cell) continue;
            let kept = cells.get(id);
            if (!kept) cells.set(id, (kept = { observed: 0, numbers: [], notNumeric: 0 }));
            kept.observed += 1;
            if (cell.number !== null) kept.numbers.push(cell.number);
            else kept.notNumeric += 1;
          }
        }
        const variables = [...cells]
          .map(([id, kept]) => {
            const meta = known.get(id);
            const dataType = meta?.dataType ?? ('Text' as const);
            return {
              observationVariableDbId: id,
              observationVariableName:
                meta?.observationVariableName ?? frame!.variables.get(id) ?? id,
              dataType,
              units: meta?.units ?? null,
              observed: kept.observed,
              summary:
                dataType === 'Numerical'
                  ? summarise(kept.numbers, { missing: 0, notNumeric: kept.notNumeric })
                  : null,
            };
          })
          .sort((a, b) => a.observationVariableName.localeCompare(b.observationVariableName));
        return { studyDbId, trialDbId: study.trialDbId, variables };
      });
    },
  };
}
