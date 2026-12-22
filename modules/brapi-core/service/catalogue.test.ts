// The local catalogue of the lists (DivPortal ADR-0005, section 2): facet values in the address, counts within the other
// facets' selection, free text and sorting, with known answers.
import { describe, expect, it } from 'vitest';
import { decodeValue, encodeValue, runList, type ListSpec } from './catalogue.ts';
import { pointOf, studyRows, studySpec, type References } from './rows.ts';

describe('facet values in the address', () => {
  it('keeps a value that fits, encodes any other, and reads back only what it wrote', () => {
    expect(encodeValue('81871c53-a03d-56df-932a-1e4f95281f7d')).toBe(
      '81871c53-a03d-56df-932a-1e4f95281f7d',
    );
    const typed = encodeValue('plant phenotyping protocol')!;
    expect(typed).toMatch(/^b64:[A-Za-z0-9_-]+$/);
    expect(decodeValue(typed)).toBe('plant phenotyping protocol');
    expect(decodeValue(encodeValue('Röhren & Söhne')!)).toBe('Röhren & Söhne');
    // A raw value that starts like an encoded one is encoded too, so it cannot be misread.
    expect(decodeValue(encodeValue('b64:x')!)).toBe('b64:x');
    expect(encodeValue('x'.repeat(80) + ' ')).toBeUndefined();
    expect(decodeValue('has space')).toBeUndefined();
    expect(decodeValue('b64:not=padded')).toBeUndefined();
  });
});

interface Row {
  id: string;
  name: string | null;
  place: string | null;
  tags: string[];
}

const spec: ListSpec<Row> = {
  facets: [
    { id: 'place', values: (r) => [r.place], label: (v) => v.toUpperCase() },
    { id: 'tag', values: (r) => r.tags, label: (v) => v },
  ],
  text: (r) => [r.name],
  sorts: { name: (r) => r.name },
  key: (r) => r.id,
};

const rows: Row[] = [
  { id: '1', name: 'Field 2016', place: 'north', tags: ['yield'] },
  { id: '2', name: 'Field 2019', place: 'north', tags: ['yield', 'height'] },
  { id: '3', name: 'Glasshouse', place: 'south', tags: ['height'] },
  { id: '4', name: null, place: null, tags: [] },
];

const query = { facets: {}, sort: 'name', dir: 'asc' as const, page: 0, pageSize: 10 };
const counts = (result: ReturnType<typeof runList<Row>>, id: string) =>
  Object.fromEntries(
    result.facets.find((f) => f.id === id)!.options.map((o) => [o.value, o.count]),
  );

interface Case {
  name: string;
  facets: Record<string, string[]>;
  ids: string[];
  place: Record<string, number>;
  tag: Record<string, number>;
}

describe('runList', () => {
  it.each<Case>([
    {
      name: 'no selection',
      facets: {},
      ids: ['1', '2', '3', '4'],
      place: { north: 2, south: 1 },
      tag: { yield: 2, height: 2 },
    },
    {
      // Within a facet any value matches; a facet's own counts ignore its own selection.
      name: 'two places',
      facets: { place: ['north', 'south'] },
      ids: ['1', '2', '3'],
      place: { north: 2, south: 1 },
      tag: { yield: 2, height: 2 },
    },
    {
      // Across facets all must match, and each facet is counted within the others.
      name: 'a place and a tag',
      facets: { place: ['north'], tag: ['height'] },
      ids: ['2'],
      place: { north: 1, south: 1 },
      tag: { yield: 2, height: 1 },
    },
    {
      // A selected value that no row has stays, with 0, so it can be cleared.
      name: 'a value no row has',
      facets: { place: ['east'] },
      ids: [],
      place: { north: 2, south: 1, east: 0 },
      tag: {},
    },
  ])('filters and counts: $name', ({ facets, ids, place, tag }) => {
    const result = runList(rows, spec, { ...query, facets });
    expect(result.rows.map((r) => r.id)).toEqual(ids);
    expect(result.total).toBe(ids.length);
    expect(counts(result, 'place')).toEqual(place);
    expect(counts(result, 'tag')).toEqual(tag);
  });

  it('searches the text fields, sorts empty names last either way, and pages', () => {
    expect(runList(rows, spec, { ...query, q: ' field ' }).rows.map((r) => r.id)).toEqual([
      '1',
      '2',
    ]);
    expect(runList(rows, spec, { ...query, dir: 'desc' }).rows.map((r) => r.id)).toEqual([
      '3',
      '2',
      '1',
      '4',
    ]);
    const second = runList(rows, spec, { ...query, page: 1, pageSize: 3 });
    expect(second.rows.map((r) => r.id)).toEqual(['4']);
    expect(second.total).toBe(4);
  });
});

describe('the study list', () => {
  it('joins the program through the trial, and has a season facet only with GET seasons', () => {
    const refs: References = {
      studies: [
        {
          studyDbId: 's1',
          studyName: 'A',
          trialDbId: 't1',
          locationDbId: 'l1',
          seasons: ['2024'],
          studyType: 'Yield Trial',
        },
      ],
      trials: [{ trialDbId: 't1', trialName: 'T', programDbId: 'p1' }],
      programs: [{ programDbId: 'p1', programName: 'P' }],
      locations: [{ locationDbId: 'l1', locationName: 'North' }],
    };
    const rows = studyRows(refs);
    expect(rows[0]).toMatchObject({ programDbId: 'p1', programName: 'P', locationName: 'North' });
    expect(studySpec(refs, rows).facets.map((f) => f.id)).not.toContain('season');
    const withSeasons = {
      ...refs,
      seasons: [{ seasonDbId: '2024', seasonName: 'Summer', year: 2024 }],
    };
    const result = runList(rows, studySpec(withSeasons, rows), query);
    expect(result.facets.find((f) => f.id === 'season')!.options).toEqual([
      { value: '2024', label: 'Summer 2024', count: 1 },
    ]);
    expect(result.facets.find((f) => f.id === 'type')!.options[0]!.value).toMatch(/^b64:/);
  });
});

describe('pointOf', () => {
  it.each([
    [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [11.27, 51.83, 112] } },
      { longitude: 11.27, latitude: 51.83 },
    ],
    // The mean of the outer ring, without its closing position.
    [
      {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
            [0, 0],
          ],
        ],
      },
      { longitude: 1, latitude: 1 },
    ],
    [{ type: 'Point', coordinates: [200, 10] }, null],
    [{ type: 'Point', coordinates: ['11', '51'] }, null],
    [null, null],
  ])('%j → %j', (geo, point) => {
    expect(pointOf(geo)).toEqual(point);
  });
});
