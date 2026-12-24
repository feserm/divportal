// brapi.germplasm through the whole pipeline over real Postgres, with brapi-mock as the BrAPI server (DivPortal
// ADR-0006): the search against both fixture sets, `POST search/germplasm` or a filtered `GET`, the link by PUI, the
// germplasm page with its sections and the study section, who may read them, invalid input, capability gating with
// each optional call switched off, and BrAPI failures answered as problems, never a 500.
import { startBrapiMock, type StartedMock } from '@divportal/brapi-mock';
import { TOKEN_SECRET } from '@divportal/brapi-client/public';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GERMPLASM_SECTION_ID, germplasmSectionModule } from './testing/gating-fixture.ts';
import { useIdentityApp } from './testing/identity-app.ts';

const TOKEN = 'brapi-germplasm-test-token-7c2a';
const OPERATOR = [
  'core.settings.read',
  'core.settings.write',
  'core.settings.secret.write',
  'brapi.client.check',
];

const harness = useIdentityApp();
const mocks: Record<string, StartedMock> = {};
beforeAll(async () => {
  for (const set of ['minimal', 'mira-0.6.0'])
    mocks[set] = await startBrapiMock({ fixtures: set, token: TOKEN });
});
afterEach(() => Object.values(mocks).forEach((mock) => mock.reset()));
afterAll(() => Promise.all(Object.values(mocks).map((mock) => mock.close())));

interface SearchAnswer {
  mode: 'lookup' | 'browse';
  result: { germplasmDbId: string; germplasmName: string | null; scientificName: string | null }[];
  page: number;
  total: number | null;
  hasMore: boolean;
  truncated: boolean;
  multiValue: boolean;
}

/**
 * A deployment connected to `set`, its operator, and a reader who holds the role `user`; with `core`, brapi.core and
 * the fixture section `test.germplasm-section` too.
 */
async function start(set = 'minimal', { core = false } = {}) {
  const mock = mocks[set]!;
  const app = await harness.start({
    permissions: OPERATOR,
    brapiClient: { env: { BRAPI_PRIVATE_HOSTS: '127.0.0.1' } },
    brapiGermplasm: true,
    ...(core
      ? {
          brapiCore: { memoMs: 0 },
          extraModules: [
            {
              id: 'test.germplasm-section',
              manifest: germplasmSectionModule,
              requires: ['@divportal/brapi-germplasm', '@divportal/core-authz'],
            },
          ],
        }
      : {}),
  });
  const operator = await app.signedIn('operator');
  const reader = await app.signedIn('reader', { roles: ['user'] });
  const current = await app.call('GET', '/settings/brapi.client', operator);
  const version = (current.body as { version: number }).version;
  expect(
    (
      await app.call('PUT', '/settings/brapi.client', {
        ...operator,
        body: { version, values: { baseUrl: mock.url } },
      })
    ).status,
  ).toBe(200);
  expect(
    (await app.call('PUT', `/secrets/${TOKEN_SECRET}`, { ...operator, body: { value: TOKEN } }))
      .status,
  ).toBe(200);
  /** What the `/serverinfo` job does: read the server's calls, so gating follows. */
  const recheck = async () => {
    await (
      app.kernel.services.get('brapi.client') as { serverinfo: { read: () => Promise<unknown> } }
    ).serverinfo.read();
    mock.requests.length = 0;
  };
  await recheck();
  const get = async (path: string) => {
    const reply = await app.call('GET', path, reader);
    return { ...reply, answer: reply.body as SearchAnswer };
  };
  const asked = () => mock.requests.map((request) => `${request.method} ${request.path}`);
  return { app, mock, operator, reader, recheck, get, asked };
}

describe('the search', () => {
  it.each([
    ['minimal', 'HOR 1000', 'germ-001'],
    ['mira-0.6.0', 'ZEA 324', '14502d15-9a39-5cbb-84b7-42c5073eb0e7'],
  ])('browses and looks up in the %s set (contract)', async (set, name, id) => {
    const { get, mock, asked } = await start(set);
    const all = await get('/germplasm?pageSize=100');
    expect(all.status).toBe(200);
    expect(all.answer).toMatchObject({ mode: 'browse', multiValue: true });
    expect(all.answer.total).toBe(mock.fixtures.entities.germplasm!.length);
    // Both servers offer `POST search/germplasm`, so it is preferred.
    expect(asked()).toEqual(['POST search/germplasm']);

    // The name is also the accession number: two searches, one row.
    const found = await get(`/germplasm?q=${encodeURIComponent(name)}`);
    expect(found.answer.mode).toBe('lookup');
    expect(found.answer.result.map((row) => row.germplasmDbId)).toEqual([id]);
    // Exact only: a part of the name finds nothing.
    const part = await get(`/germplasm?q=${encodeURIComponent(name.split(' ')[0]!)}`);
    expect(part.answer.result).toEqual([]);
  });

  it('pages through the server, and shows MIRA-style species without repeating the genus', async () => {
    const { get, mock } = await start('minimal');
    const second = (await get('/germplasm?pageSize=10&page=1')).answer;
    expect(second.result).toHaveLength(10);
    expect(second).toMatchObject({ page: 1, total: 29, hasMore: true });
    expect(mock.requests.at(-1)?.body).toMatchObject({ page: 1, pageSize: 10 });
    const binomial = (await get('/germplasm?q=HOR%201025')).answer.result[0]!;
    expect(binomial.scientificName).toBe('Hordeum vulgare');
  });

  it('falls back to a filtered GET without POST search/germplasm, and then refuses lists', async () => {
    const { get, mock, recheck, asked } = await start('mira-0.6.0');
    mock.switches.calls['POST search/germplasm'] = false;
    await recheck();
    const one = await get('/germplasm?q=B73');
    expect(one.status).toBe(200);
    expect(one.answer.multiValue).toBe(false);
    expect(one.answer.result.map((row) => row.germplasmName)).toEqual(['B73']);
    expect(asked().every((call) => call === 'GET germplasm')).toBe(true);
    const list = await get(`/germplasm?list=${encodeURIComponent('B73\nN22')}`);
    expect(list.status).toBe(422);
    expect(list.body).toMatchObject({ type: 'search-not-supported' });
  });

  it('is refused to a caller without brapi.germplasm.read, and to nobody signed in', async () => {
    const { app, operator } = await start();
    for (const path of ['/germplasm', '/germplasm/by-pui?pui=x']) {
      expect((await app.call('GET', path, operator)).status, path).toBe(403);
      expect((await app.call('GET', path)).status, path).toBe(401);
    }
  });

  it.each([
    ['a page size over 100', '/germplasm?pageSize=101'],
    ['a value over 200 characters', `/germplasm?q=${'x'.repeat(201)}`],
    ['both q and list', '/germplasm?q=B73&list=N22'],
    [
      'a list of 101 lines',
      `/germplasm?list=${encodeURIComponent(Array.from({ length: 101 }, (_, i) => `G${i}`).join('\n'))}`,
    ],
    ['an unknown field', '/germplasm?colour=red'],
    ['by-pui without a PUI', '/germplasm/by-pui'],
    ['a PUI over 500 characters', `/germplasm/by-pui?pui=${'x'.repeat(501)}`],
  ])('answers 422 for %s', async (_case, path) => {
    const { get } = await start();
    expect((await get(path)).status).toBe(422);
  });
});

describe('a link by PUI', () => {
  it.each([
    ['urn:example:HOR 1026/ä?x#1', ['germ-027']],
    ['https://doi.org/10.25642/EXAMPLE/SHARED', ['germ-028', 'germ-029']],
    ['https://doi.org/10.25642/EXAMPLE/NONE', []],
  ])('resolves %s', async (pui, ids) => {
    const { get } = await start();
    const reply = await get(`/germplasm/by-pui?pui=${encodeURIComponent(pui)}`);
    expect(reply.status).toBe(200);
    const { matches } = reply.body as { matches: { germplasmDbId: string }[] };
    expect(matches.map((match) => match.germplasmDbId).sort()).toEqual(ids);
  });
});

describe('capability gating', () => {
  it('without GET germplasm the module disappears', async () => {
    const { get, mock, recheck, app, reader } = await start();
    expect((await get('/germplasm')).status).toBe(200);
    mock.switches.calls['GET germplasm'] = false;
    await recheck();
    for (const path of ['/germplasm', '/germplasm/by-pui?pui=x'])
      expect((await get(path)).status, path).toBe(404);
    const navigation = (await app.call('GET', '/ui/navigation', reader)).body as {
      nav: { path: string }[];
    };
    expect(navigation.nav.map((entry) => entry.path)).not.toContain('/germplasm');
  });
});

describe('BrAPI failures', () => {
  it('answers a busy server as 503 with Retry-After', async () => {
    const { get, mock } = await start();
    mock.switches.refuse = { status: 429, retryAfterSeconds: 120, count: 10 };
    const busy = await get('/germplasm?q=HOR%201000');
    expect(busy.status).toBe(503);
    expect(busy.body).toMatchObject({ type: 'brapi-busy' });
    expect(Number(busy.res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('answers a failing server as 502, never 500 and never with its body', async () => {
    const { get, mock } = await start();
    mock.switches.refuse = { status: 500, count: 10 };
    const down = await get('/germplasm');
    expect(down.status).toBe(502);
    expect(down.body).toMatchObject({ type: 'brapi-unavailable' });
    expect(JSON.stringify(down.body)).not.toContain('Refused by a switch');
  });
});

interface PageAnswer {
  germplasmDbId: string;
  germplasmName: string | null;
  documentationURL: string | null;
  origin: { points: unknown[]; withoutCoordinates: number };
  sections: { id: string }[];
}
interface PassportAnswer {
  passport: {
    facts: { key: string; value: string; link: string | null }[];
    collectingSite: unknown;
  } | null;
}

const page = (id: string, part = '') => `/germplasm/${encodeURIComponent(id)}${part}`;
const OWN = ['brapi.germplasm.passport', 'brapi.germplasm.studies'];

describe('the germplasm page', () => {
  it.each([
    // `minimal` offers the single-item call, `mira-0.6.0` does not: the filtered list stands in.
    ['minimal', 'germ-001', 'GET germplasm/germ-001'],
    ['mira-0.6.0', '14502d15-9a39-5cbb-84b7-42c5073eb0e7', 'GET germplasm'],
  ])('reads a germplasm from the %s set, with its sections (contract)', async (set, id, first) => {
    const { get, asked } = await start(set, { core: true });
    const reply = await get(page(id));
    expect(reply.status).toBe(200);
    const g = reply.body as PageAnswer;
    expect(g.germplasmDbId).toBe(id);
    expect(asked()[0]).toBe(first);
    expect(g.sections.map((section) => section.id)).toEqual([...OWN, GERMPLASM_SECTION_ID]);
    for (const part of ['/mcpd', '/studies'])
      expect((await get(page(id, part))).status, part).toBe(200);
  });

  it('gives the origin, the passport with safe links only, and its studies linked to brapi.core', async () => {
    const { get } = await start('minimal', { core: true });
    const g = (await get(page('germ-001'))).body as PageAnswer;
    expect(g.origin).toMatchObject({ withoutCoordinates: 1 });
    expect(g.origin.points).toHaveLength(2);
    expect(g.documentationURL).toBe('https://example.org/accessions/HOR-1000');
    expect(((await get(page('germ-002'))).body as PageAnswer).documentationURL).toBeNull();

    const { passport } = (await get(page('germ-001', '/mcpd'))).body as PassportAnswer;
    const fact = (key: string) => passport!.facts.find((f) => f.key === key);
    expect(fact('donorAccessionPui')?.link).toBe('https://doi.org/10.25642/EXAMPLE/DONOR-1');
    // Remarks are text for the page to escape, never markup.
    expect(fact('remarks')?.value).toContain('<script>');
    expect(fact('remarks')?.link).toBeNull();
    expect(passport!.collectingSite).toEqual({ latitude: 51.82, longitude: 11.28 });
    const other = ((await get(page('germ-002', '/mcpd'))).body as PassportAnswer).passport!;
    expect(other.facts.find((f) => f.key === 'donorAccessionPui')?.link).toBeNull();
    expect(other.collectingSite).toBeNull();
    // No MCPD for this germplasm: no passport, not an error.
    expect(((await get(page('germ-004', '/mcpd'))).body as PassportAnswer).passport).toBeNull();

    const studies = (await get(page('germ-001', '/studies'))).body as {
      studies: { studyDbId: string; units: number }[];
      linkable: boolean;
    };
    expect(studies.linkable).toBe(true);
    expect(studies.studies.map((s) => [s.studyDbId, s.units])).toEqual([
      ['study-1', 1],
      ['study-2', 1],
      ['study-3', 1],
      ['study-4', 6],
      // The phenotyping showcase (ADR-0009, section 11): two plots and two plants, and one plot.
      ['study-5', 4],
      ['study-6', 1],
    ]);
  });

  it('does not link studies without brapi.core, and says when a germplasm is unknown', async () => {
    const { get } = await start('minimal');
    const s0 = await get(page('germ-001', '/studies'));
    expect(s0.status).toBe(200);
    expect((s0.body as { linkable: boolean }).linkable).toBe(false);
    const unknown = await get(page('no-such-germplasm'));
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ type: 'germplasm-not-found' });
  });

  it("adds the germplasm of a study to brapi.core's study page, with their PUIs", async () => {
    const { get } = await start('minimal', { core: true });
    const study = (await get('/studies/study-1')).body as { sections: { id: string }[] };
    expect(study.sections.map((section) => section.id)).toContain('brapi.germplasm.in-study');
    const grown = (await get('/studies/study-1/germplasm')).body as {
      germplasm: { germplasmDbId: string; germplasmPUI: string | null }[];
    };
    expect(grown.germplasm.length).toBeGreaterThan(0);
    expect(grown.germplasm.find((g) => g.germplasmDbId === 'germ-001')?.germplasmPUI).toBe(
      'https://doi.org/10.25642/EXAMPLE/001',
    );
  });

  it('is refused to a caller without brapi.germplasm.read, and to nobody signed in', async () => {
    const { app, operator } = await start();
    for (const path of [
      page('germ-001'),
      page('germ-001', '/mcpd'),
      page('germ-001', '/studies'),
      '/studies/study-1/germplasm',
    ]) {
      expect((await app.call('GET', path, operator)).status, path).toBe(403);
      expect((await app.call('GET', path)).status, path).toBe(401);
    }
  });

  it('answers 422 for an identifier longer than any BrAPI server would give', async () => {
    const { get } = await start();
    expect((await get(page('x'.repeat(201)))).status).toBe(422);
    expect((await get(`/studies/${'x'.repeat(201)}/germplasm`)).status).toBe(422);
  });

  it('answers a busy server on the page as 503, not 500', async () => {
    const { get, mock } = await start();
    mock.switches.refuse = { status: 429, retryAfterSeconds: 30, count: 10 };
    const busy = await get(page('germ-001'));
    expect(busy.status).toBe(503);
    expect(busy.body).toMatchObject({ type: 'brapi-busy' });
  });
});

describe('capability gating of the page', () => {
  it.each([
    [
      'GET germplasm/{germplasmDbId}/mcpd',
      ['brapi.germplasm.passport', GERMPLASM_SECTION_ID],
      '/mcpd',
    ],
    ['GET observationunits', ['brapi.germplasm.studies'], '/studies'],
  ])('without %s only its sections go', async (call, gone, part) => {
    const { get, mock, recheck } = await start('minimal', { core: true });
    mock.switches.calls[call] = false;
    await recheck();
    const g = (await get(page('germ-001'))).body as PageAnswer;
    const ids = g.sections.map((section) => section.id);
    for (const id of gone) expect(ids).not.toContain(id);
    expect(ids.length).toBe(3 - gone.length);
    expect((await get(page('germ-001', part))).status).toBe(404);
    if (call === 'GET observationunits') {
      const study = (await get('/studies/study-1')).body as { sections: { id: string }[] };
      expect(study.sections.map((section) => section.id)).not.toContain('brapi.germplasm.in-study');
    }
  });

  it('without GET germplasm/{germplasmDbId} the page reads the filtered list instead', async () => {
    const { get, mock, recheck, asked } = await start();
    mock.switches.calls['GET germplasm/{germplasmDbId}'] = false;
    await recheck();
    expect((await get(page('germ-001'))).status).toBe(200);
    expect(asked()).toEqual(['GET germplasm']);
  });
});
