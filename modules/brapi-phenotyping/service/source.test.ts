// The bounds of one results view (DivPortal ADR-0009, section 2): read per study, checked from the first pages before
// the remaining pages are read, refused with each study's size, never cut; and the memo.
import { describe, expect, it } from 'vitest';
import type { BrapiClient, Page, SearchFilter } from '@divportal/brapi-client/public';
import { createLiveSource, MAX_STUDIES, ResultsTooLarge, TooManyStudies } from './source.ts';

/** A fake client: per study, its units and observations in pages of `pageSize`; it records what it was asked. */
function fakeClient(sizes: Record<string, { units: number; observations: number }>, pageSize = 10) {
  const asked: string[] = [];
  const client = {
    searchPages(entity: string, filter: SearchFilter) {
      const study = (filter.studyDbIds as string[])[0]!;
      const count =
        entity === 'observationunits' ? sizes[study]!.units : sizes[study]!.observations;
      const items = Array.from({ length: count }, (_, index) =>
        entity === 'observationunits'
          ? { observationUnitDbId: `${study}-u${index}`, studyDbId: study }
          : {
              observationDbId: `${study}-o${index}`,
              observationUnitDbId: `${study}-u${index % Math.max(1, sizes[study]!.units)}`,
              observationVariableDbId: 'v1',
              value: String(index),
            },
      );
      const pages = Math.max(1, Math.ceil(count / pageSize));
      // eslint-disable-next-line @typescript-eslint/require-await -- a fake: every page is at hand
      return (async function* (): AsyncGenerator<Page> {
        for (let page = 0; page < pages; page += 1) {
          asked.push(`${entity} ${study} ${page}`);
          yield {
            data: items.slice(page * pageSize, (page + 1) * pageSize),
            pagination: { currentPage: page, pageSize, totalCount: count, totalPages: pages },
            cached: false,
          };
        }
      })();
    },
  };
  return { client: client as unknown as BrapiClient, asked };
}

describe('the live source', () => {
  it('reads each study whole: units, then observations', async () => {
    const { client, asked } = fakeClient({ a: { units: 3, observations: 25 } });
    const source = createLiveSource({
      client: () => client,
      resultsLimit: () => Promise.resolve(1000),
    });
    const [frame] = await source.frames(['a']);
    expect(frame).toMatchObject({ studyDbId: 'a', observations: 25, calls: 4 });
    expect(frame!.units).toHaveLength(3);
    expect(asked).toEqual([
      'observationunits a 0',
      'observations a 0',
      'observations a 1',
      'observations a 2',
    ]);
  });

  it.each([
    // 2 studies × (1 unit page + 30 observation pages) = 62 calls > 50.
    [
      'calls',
      { a: { units: 1, observations: 300 }, b: { units: 1, observations: 300 } },
      1_000_000,
    ],
    // 120 observations over a limit of 100, in few calls.
    ['observations', { a: { units: 1, observations: 60 }, b: { units: 1, observations: 60 } }, 100],
  ])(
    'refuses a view over the bound on %s after the first pages, listing each study',
    async (_, sizes, limit) => {
      const { client, asked } = fakeClient(sizes);
      const source = createLiveSource({
        client: () => client,
        resultsLimit: () => Promise.resolve(limit),
      });
      const refusal = await source.frames(['b', 'a']).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(ResultsTooLarge);
      expect((refusal as ResultsTooLarge).extensions).toMatchObject({
        studies: [
          { studyDbId: 'b', units: 1, observations: sizes.b.observations },
          { studyDbId: 'a', units: 1, observations: sizes.a.observations },
        ],
      });
      // Only the first page of observations of each study was read.
      expect(asked.filter((call) => call.startsWith('observations'))).toEqual([
        'observations b 0',
        'observations a 0',
      ]);
    },
  );

  it(`refuses more than ${MAX_STUDIES} studies before reading`, async () => {
    const { client, asked } = fakeClient({});
    const source = createLiveSource({
      client: () => client,
      resultsLimit: () => Promise.resolve(1000),
    });
    const ids = Array.from({ length: MAX_STUDIES + 1 }, (_, index) => `s${index}`);
    await expect(source.frames(ids)).rejects.toBeInstanceOf(TooManyStudies);
    expect(asked).toEqual([]);
  });

  it('remembers a frame for the memo time, and counts it towards the bounds', async () => {
    let now = 0;
    const { client, asked } = fakeClient({
      a: { units: 1, observations: 60 },
      b: { units: 1, observations: 60 },
    });
    const source = createLiveSource({
      client: () => client,
      resultsLimit: () => Promise.resolve(100),
      now: () => now,
    });
    await source.frames(['a']);
    const read = asked.length;
    await source.frames(['a']);
    expect(asked).toHaveLength(read);
    // A remembered study still counts: a + b is over the limit whether a is remembered or not.
    await expect(source.frames(['a', 'b'])).rejects.toBeInstanceOf(ResultsTooLarge);
    now = 60_000;
    await source.frames(['a']);
    expect(asked.length).toBeGreaterThan(read);
  });
});
