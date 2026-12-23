// The deduplication of studies from a germplasm's units, and of germplasm from a study's units, with known answers.
import { describe, expect, it } from 'vitest';
import { germplasmOfUnits, studiesOfUnits } from './units.ts';

const unit = (study: string | null, name: string | null, extra: Record<string, unknown> = {}) => ({
  studyDbId: study,
  studyName: name,
  ...extra,
});

describe('studiesOfUnits', () => {
  it.each([
    ['no units', [], { rows: [], without: 0 }],
    [
      'units of two studies: one row each, counted, sorted by name',
      [
        unit('s2', 'Field 2019'),
        unit('s1', 'Glasshouse'),
        unit('s2', 'Field 2019'),
        unit('s2', 'Field 2019'),
      ],
      {
        rows: [
          {
            studyDbId: 's2',
            studyName: 'Field 2019',
            trialName: null,
            locationName: null,
            units: 3,
          },
          {
            studyDbId: 's1',
            studyName: 'Glasshouse',
            trialName: null,
            locationName: null,
            units: 1,
          },
        ],
        without: 0,
      },
    ],
    [
      'the first name a unit gives; a study without one last; units without a study counted apart',
      [
        unit('s9', null),
        unit('s3', null, { locationName: 'IPK' }),
        unit('s3', 'Trial A', { trialName: 'T', locationName: 'Elsewhere' }),
        unit(null, 'lost'),
        { observationUnitDbId: 'u' },
      ],
      {
        rows: [
          { studyDbId: 's3', studyName: 'Trial A', trialName: 'T', locationName: 'IPK', units: 2 },
          { studyDbId: 's9', studyName: null, trialName: null, locationName: null, units: 1 },
        ],
        without: 2,
      },
    ],
  ])('%s', (_case, units, expected) => {
    expect(studiesOfUnits(units)).toEqual(expected);
  });
});

describe('germplasmOfUnits', () => {
  it('gives one row per germplasm with its units, and counts units without one', () => {
    expect(
      germplasmOfUnits([
        { germplasmDbId: 'g2', germplasmName: 'B73' },
        { germplasmDbId: 'g1', germplasmName: 'ZEA 324' },
        { germplasmDbId: 'g2', germplasmName: 'B73' },
        { germplasmDbId: '', germplasmName: 'x' },
      ]),
    ).toEqual({
      rows: [
        { germplasmDbId: 'g2', germplasmName: 'B73', germplasmPUI: null, units: 2 },
        { germplasmDbId: 'g1', germplasmName: 'ZEA 324', germplasmPUI: null, units: 1 },
      ],
      without: 1,
    });
  });
});
