// A generated fixture set for the performance check of the results view (DivPortal ADR-0009, section 11): one trial of
// 10,000 units in four studies, each unit with a time series of two numerical variables, about 100,000 observations.
// It is not a recording: the calls, the program, the location and the variables are MIRA 0.6.0's, everything else is
// made here, the same every time (no randomness).
import { loadFixtureSet, type FixtureSet } from './fixtures.ts';

export const LARGE_TRIAL = {
  trialDbId: 'large-trial',
  trialName: 'Large Benchmark Trial',
} as const;

export interface LargeTrialOptions {
  /** Units in the trial (default 10,000). */
  units?: number;
  studies?: number;
  germplasm?: number;
  /** Time points per unit and variable (default 5). */
  timePoints?: number;
}

const PLANT_HEIGHT = '7da1073e-1376-55ea-918b-e984f137499a';
const GROWTH_STAGE = '1655b258-5e32-5fb6-8b81-f4874b3fc89e';

export function generateLargeTrial(options: LargeTrialOptions = {}): FixtureSet {
  const { units = 10_000, studies = 4, germplasm = 500, timePoints = 5 } = options;
  const mira = loadFixtureSet('mira-0.6.0');
  const location = (mira.entities.locations ?? [])[0] as Record<string, unknown>;
  const program = (mira.entities.programs ?? [])[0] as Record<string, unknown>;
  const locationDbId = String(location.locationDbId);
  const locationName = String(location.locationName);

  const germplasmList = Array.from({ length: germplasm }, (_, n) => {
    const id = `lg-${String(n).padStart(4, '0')}`;
    return {
      germplasmDbId: id,
      germplasmName: `LG ${String(n).padStart(4, '0')}`,
      germplasmPUI: `https://doi.org/10.0000/large/${id}`,
      defaultDisplayName: `LG ${String(n).padStart(4, '0')}`,
      commonCropName: 'maize',
      genus: 'Zea',
      species: 'mays',
      synonyms: [],
      donors: [],
      storageTypes: [],
      taxonIds: [],
      externalReferences: [],
    };
  });
  const studyList = Array.from({ length: studies }, (_, n) => ({
    studyDbId: `large-study-${n + 1}`,
    studyName: `Large Study ${n + 1}`,
    trialDbId: LARGE_TRIAL.trialDbId,
    trialName: LARGE_TRIAL.trialName,
    locationDbId,
    locationName,
    programDbId: program.programDbId ?? null,
    programName: program.programName ?? null,
    seasons: [],
    active: true,
    startDate: '2024-04-01T00:00:00.000Z',
    endDate: '2024-09-30T00:00:00.000Z',
    externalReferences: [],
  }));

  const unitList: Record<string, unknown>[] = [];
  const observations: Record<string, unknown>[] = [];
  for (let n = 0; n < units; n += 1) {
    const study = studyList[n % studies]!;
    const g = germplasmList[n % germplasm]!;
    const id = `lu-${String(n).padStart(5, '0')}`;
    const name = `${g.germplasmName}-${study.studyDbId}-${n}`;
    unitList.push({
      observationUnitDbId: id,
      observationUnitName: name,
      observationUnitPUI: null,
      germplasmDbId: g.germplasmDbId,
      germplasmName: g.germplasmName,
      locationDbId,
      locationName,
      studyDbId: study.studyDbId,
      studyName: study.studyName,
      trialDbId: LARGE_TRIAL.trialDbId,
      trialName: LARGE_TRIAL.trialName,
      observationUnitPosition: {
        observationLevel: { levelName: 'plot', levelCode: String(n), levelOrder: 3 },
        positionCoordinateX: String(n % 100),
        positionCoordinateY: String(Math.floor(n / 100) % 100),
        positionCoordinateXType: 'GRID_COL',
        positionCoordinateYType: 'GRID_ROW',
        observationLevelRelationships: [
          { levelName: 'rep', levelCode: String((n % 2) + 1), levelOrder: 1 },
          { levelName: 'block', levelCode: String((n % 10) + 1), levelOrder: 2 },
        ],
      },
      treatments: [],
      externalReferences: [],
    });
    for (let t = 0; t < timePoints; t += 1) {
      const day = `2024-06-${String(1 + t * 7).padStart(2, '0')}T00:00:00.000Z`;
      // Heights grow over time and differ by germplasm; stages count up.
      const height = 20 + t * 15 + (n % germplasm) / 10 + (n % 7);
      for (const [variable, variableName, value] of [
        [PLANT_HEIGHT, 'Plant_Height', height.toFixed(1)],
        [GROWTH_STAGE, 'Growth.Stage', String(t + 1)],
      ] as const) {
        observations.push({
          observationDbId: `lo-${n}-${t}-${variable.slice(0, 4)}`,
          observationTimeStamp: day,
          observationUnitDbId: id,
          observationUnitName: name,
          observationVariableDbId: variable,
          observationVariableName: variableName,
          germplasmDbId: g.germplasmDbId,
          germplasmName: g.germplasmName,
          studyDbId: study.studyDbId,
          value,
          season: null,
          collector: null,
          externalReferences: [],
        });
      }
    }
  }

  return {
    name: 'large-trial',
    serverinfo: mira.serverinfo,
    entities: {
      ...mira.entities,
      trials: [
        {
          trialDbId: LARGE_TRIAL.trialDbId,
          trialName: LARGE_TRIAL.trialName,
          programDbId: program.programDbId ?? null,
          programName: program.programName ?? null,
          active: true,
          startDate: '2024-04-01T00:00:00.000Z',
          endDate: '2024-09-30T00:00:00.000Z',
          externalReferences: [],
        },
      ],
      studies: studyList,
      germplasm: germplasmList,
      observationunits: unitList,
      observations,
    },
    details: {},
  };
}
