// Paging and the search decision (DivPortal ADR-0004, sections 4 and 5), over a fake request layer.
import type { BrapiCall } from '@divportal/contracts/brapi';
import { describe, expect, it } from 'vitest';
import { settingsSchema } from '../settings-schema.ts';
import { createClient, filterAsQuery } from './client.ts';
import { BrapiError } from './errors.ts';
import type { BrapiAnswer, RequestOptions, Requests } from './requests.ts';

type Handler = (call: BrapiCall, options: RequestOptions) => BrapiAnswer;

function setup(
  handler: Handler,
  options: { offered?: string[]; declared?: BrapiCall[]; settings?: Record<string, unknown> } = {},
) {
  const seen: { call: string; options: RequestOptions }[] = [];
  const requests = {
    request: (call: BrapiCall, requestOptions: RequestOptions = {}) => {
      seen.push({ call: `${call.method} ${call.service}`, options: requestOptions });
      return Promise.resolve(handler(call, requestOptions));
    },
    active: 0,
  } as unknown as Requests;
  const settings = settingsSchema.parse({ pageSize: 10, maxPages: 5, ...options.settings });
  const offered = new Set(options.offered ?? []);
  const client = createClient(
    {
      requests,
      settings: () => Promise.resolve(settings),
      capabilities: {
        offers: (call) => Promise.resolve(offered.has(`${call.method} ${call.service}`)),
        snapshot: () => Promise.resolve(undefined),
        refresh: () => {},
      },
      sleep: () => Promise.resolve(),
    },
    {
      id: 'test.reader',
      brapi: {
        requires: options.declared ?? [
          { service: 'germplasm', method: 'GET' },
          { service: 'search/germplasm', method: 'POST' },
        ],
      },
    },
  );
  return { client, seen };
}

const list = (data: unknown[], totalPages?: number): BrapiAnswer => ({
  status: 200,
  cached: false,
  envelope: {
    metadata: totalPages === undefined ? {} : { pagination: { totalPages, currentPage: 0 } },
    result: { data },
  },
});

const items = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: from + i }));

const collect = async <T>(iterator: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const item of iterator) out.push(item);
  return out;
};

const GERMPLASM: BrapiCall = { service: 'germplasm', method: 'GET' };

describe('paging', () => {
  it('follows metadata.pagination over a few pages and stops after the last', async () => {
    const { client, seen } = setup(
      (_call, options) => {
        const page = Number(options.query!.page);
        return list(items(page * 10, page < 2 ? 10 : 3), 3);
      },
      { offered: ['GET germplasm'] },
    );
    const all = await collect(client.list(GERMPLASM));
    expect(all).toHaveLength(23);
    expect(seen.map((s) => s.options.query)).toEqual([
      { page: 0, pageSize: 10 },
      { page: 1, pageSize: 10 },
      { page: 2, pageSize: 10 },
    ]);
  });

  it('without totalPages, stops after a short page', async () => {
    const { client, seen } = setup(
      (_call, options) => list(items(0, Number(options.query!.page) === 0 ? 10 : 4)),
      { offered: ['GET germplasm'] },
    );
    expect(await collect(client.list(GERMPLASM))).toHaveLength(14);
    expect(seen).toHaveLength(2);
  });

  it('refuses to go past the page cap instead of cutting the result short', async () => {
    const { client, seen } = setup(() => list(items(0, 10), 100), { offered: ['GET germplasm'] });
    await expect(collect(client.list(GERMPLASM, { maxPages: 3 }))).rejects.toMatchObject({
      kind: 'too-large',
    });
    expect(seen).toHaveLength(3);
    // A caller may lower the cap, never raise it above the setting (5).
    seen.length = 0;
    await expect(collect(client.list(GERMPLASM, { maxPages: 50 }))).rejects.toMatchObject({
      kind: 'too-large',
    });
    expect(seen).toHaveLength(5);
  });

  it('asks for the page size of the entity, and a caller may only lower it (ADR-0009)', async () => {
    const OBSERVATIONS: BrapiCall = { service: 'observations', method: 'GET' };
    const { client, seen } = setup(() => list([], 1), {
      offered: ['GET germplasm', 'GET observations'],
      declared: [GERMPLASM, OBSERVATIONS],
      settings: { pageSizes: { observations: 50 } },
    });
    await collect(client.list(OBSERVATIONS));
    await collect(client.list(OBSERVATIONS, { pageSize: 500 }));
    await collect(client.list(GERMPLASM));
    expect(seen.map((s) => s.options.query!.pageSize)).toEqual([50, 50, 10]);
  });

  it('follows a server that answers smaller pages than asked for, even without totalPages', async () => {
    // The server caps at 4: whatever is asked, a page holds 4 items from `page * 4`, and it says so.
    const { client, seen } = setup(
      (_call, options) => {
        const page = Number(options.query!.page);
        return {
          ...list(items(page * 4, page < 2 ? 4 : 1)),
          envelope: {
            metadata: { pagination: { pageSize: 4 } },
            result: { data: items(page * 4, page < 2 ? 4 : 1) },
          },
        };
      },
      { offered: ['GET germplasm'] },
    );
    const all = await collect(client.list<{ id: number }>(GERMPLASM));
    expect(all.map((item) => item.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(seen.map((s) => s.options.query!.pageSize)).toEqual([10, 4, 4]);
  });
});

describe('the search decision', () => {
  it('uses POST search/{entity} when it is declared and offered, and pages through the body', async () => {
    const { client, seen } = setup(
      (_call, options) => {
        const page = (options.body as { page: number }).page;
        return list(items(page * 10, page === 0 ? 10 : 2), 2);
      },
      { offered: ['POST search/germplasm', 'GET germplasm'] },
    );
    const found = await collect(client.search('germplasm', { germplasmPUIs: ['a', 'b'] }));
    expect(found).toHaveLength(12);
    expect(seen.map((s) => [s.call, s.options.body])).toEqual([
      ['POST search/germplasm', { germplasmPUIs: ['a', 'b'], page: 0, pageSize: 10 }],
      ['POST search/germplasm', { germplasmPUIs: ['a', 'b'], page: 1, pageSize: 10 }],
    ]);
  });

  it('falls back to a filtered GET when the server does not offer the POST', async () => {
    const { client, seen } = setup(() => list(items(0, 1), 1), { offered: ['GET germplasm'] });
    await collect(client.search('germplasm', { germplasmPUIs: ['a'], genus: 'Hordeum' }));
    expect(seen).toEqual([
      {
        call: 'GET germplasm',
        options: { query: { germplasmPUI: 'a', genus: 'Hordeum', page: 0, pageSize: 10 } },
      },
    ]);
  });

  it('refuses a GET fallback that would need several values in one field, without a request', async () => {
    const { client, seen } = setup(() => list([]), { offered: ['GET germplasm'] });
    await expect(
      collect(client.search('germplasm', { germplasmPUIs: ['a', 'b'] })),
    ).rejects.toMatchObject({ kind: 'query-not-supported' });
    expect(seen).toEqual([]);
    expect(() => filterAsQuery('germplasm', { familyCodes: ['x'] })).toThrow(BrapiError);
  });

  it('refuses when neither the POST nor the GET is offered', async () => {
    const { client } = setup(() => list([]), { offered: [] });
    await expect(collect(client.search('germplasm', {}))).rejects.toMatchObject({
      kind: 'not-offered',
      call: 'GET germplasm',
    });
  });

  it('polls a 202 until the results are ready, through the call the POST implies', async () => {
    let polls = 0;
    const { client, seen } = setup(
      (call) => {
        if (call.method === 'POST')
          return {
            status: 202,
            cached: false,
            envelope: { metadata: {}, result: { searchResultsDbId: 'r1' } },
          };
        polls += 1;
        if (polls === 1)
          return {
            status: 202,
            cached: false,
            envelope: { metadata: {}, result: { searchResultsDbId: 'r1' } },
          };
        return list(items(0, 3), 1);
      },
      { offered: ['POST search/germplasm'] },
    );
    expect(await collect(client.search('germplasm', { genus: ['Hordeum'] }))).toHaveLength(3);
    expect(seen.map((s) => [s.call, s.options.path, s.options.noCache])).toEqual([
      ['POST search/germplasm', undefined, undefined],
      ['GET search/germplasm/{searchResultsDbId}', { searchResultsDbId: 'r1' }, true],
      ['GET search/germplasm/{searchResultsDbId}', { searchResultsDbId: 'r1' }, true],
    ]);
  });
});

describe('one page of a search', () => {
  it('asks for exactly that page, by POST or by a filtered GET, with the size capped by the setting', async () => {
    const post = setup(() => list(items(20, 5), 3), {
      offered: ['POST search/germplasm', 'GET germplasm'],
    });
    const page = await post.client.searchPage(
      'germplasm',
      { genus: ['Zea'] },
      { page: 2, pageSize: 50 },
    );
    expect(page.data).toHaveLength(5);
    expect(post.seen.map((s) => [s.call, s.options.body])).toEqual([
      ['POST search/germplasm', { genus: ['Zea'], page: 2, pageSize: 10 }],
    ]);

    const get = setup(() => list(items(0, 1), 1), { offered: ['GET germplasm'] });
    await get.client.searchPage('germplasm', { accessionNumbers: ['A1'] }, { page: 1 });
    expect(get.seen.map((s) => [s.call, s.options.query])).toEqual([
      ['GET germplasm', { accessionNumber: 'A1', page: 1, pageSize: 10 }],
    ]);
  });
});

describe('the quirk observationsByUnit', () => {
  const declared: BrapiCall[] = [
    { service: 'search/observations', method: 'POST' },
    { service: 'observations', method: 'GET' },
    { service: 'search/observationunits', method: 'POST' },
    { service: 'observationunits', method: 'GET' },
  ];
  // A server like the BrAPI Community Test Server: units by study, but no observations by study.
  const server: Handler = (call, options) => {
    const filter = (call.method === 'POST' ? options.body : options.query) as Record<
      string,
      unknown
    >;
    if (call.service.endsWith('observationunits'))
      return list(
        ['u1', 'u2', 'u3'].map((id) => ({ observationUnitDbId: id })),
        1,
      );
    if (filter.studyDbIds !== undefined || filter.studyDbId !== undefined) return list([], 1);
    const units = (filter.observationUnitDbIds ?? [filter.observationUnitDbId]) as string[];
    return list(
      units.map((id) => ({ observationDbId: `o-${id}` })),
      1,
    );
  };
  const all = [
    'POST search/observations',
    'GET observations',
    'POST search/observationunits',
    'GET observationunits',
  ];
  const ids = (pages: { data: unknown[] }[]) =>
    pages.flatMap((page) =>
      page.data.map((o) => (o as { observationDbId: string }).observationDbId),
    );

  it('is off by default: observations are read by study, as BrAPI 2.1 says', async () => {
    const { client, seen } = setup(server, { offered: all, declared });
    expect(ids(await collect(client.searchPages('observations', { studyDbIds: ['s1'] })))).toEqual(
      [],
    );
    expect(seen.map((s) => s.call)).toEqual(['POST search/observations']);
  });

  it('reads the observations of a study through its units: one search for all of them, or one GET per unit', async () => {
    const quirks = { quirks: { observationsByUnit: true } };
    const post = setup(server, { offered: all, declared, settings: quirks });
    const filter = { studyDbIds: ['s1'], observationVariableDbIds: ['v1'] };
    expect(ids(await collect(post.client.searchPages('observations', filter)))).toEqual([
      'o-u1',
      'o-u2',
      'o-u3',
    ]);
    expect(post.seen.map((s) => s.call)).toEqual([
      'POST search/observationunits',
      'POST search/observations',
    ]);
    expect(post.seen[1]!.options.body).toMatchObject({
      observationUnitDbIds: ['u1', 'u2', 'u3'],
      observationVariableDbIds: ['v1'],
    });
    expect(post.seen[1]!.options.body).not.toHaveProperty('studyDbIds');

    const get = setup(server, {
      offered: ['GET observations', 'GET observationunits'],
      declared,
      settings: quirks,
    });
    expect(
      ids(await collect(get.client.searchPages('observations', { studyDbIds: ['s1'] }))),
    ).toEqual(['o-u1', 'o-u2', 'o-u3']);
    expect(get.seen.map((s) => s.call)).toEqual([
      'GET observationunits',
      'GET observations',
      'GET observations',
      'GET observations',
    ]);
  });
});
