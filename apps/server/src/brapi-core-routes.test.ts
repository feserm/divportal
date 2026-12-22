// The lists and the study page of brapi.core through the whole pipeline over real Postgres, with brapi-mock as the BrAPI server
// (DivPortal ADR-0005): who may read them, invalid input, capability gating with each call switched off, and BrAPI
// failures answered as problems, never a 500.
import { startBrapiMock, type StartedMock } from '@divportal/brapi-mock';
import { TOKEN_SECRET } from '@divportal/brapi-client/public';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useIdentityApp } from './testing/identity-app.ts';

const TOKEN = 'brapi-core-test-token-3e1d';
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

interface ListAnswer {
  metadata: { totalCount: number };
  result: Record<string, unknown>[];
  facets: { id: string; options: { value: string; label: string; count: number }[] }[];
  seasons?: boolean;
}

/** A deployment connected to `set`, its operator, and a reader who holds the role `user`. */
async function start(set = 'minimal') {
  const mock = mocks[set]!;
  const app = await harness.start({
    permissions: OPERATOR,
    brapiClient: { env: { BRAPI_PRIVATE_HOSTS: '127.0.0.1' } },
    brapiCore: { memoMs: 0 },
  });
  const operator = await app.signedIn('operator');
  const reader = await app.signedIn('reader', { roles: ['user'] });
  const save = async (module: string, values: Record<string, unknown>) => {
    const current = await app.call('GET', `/settings/${module}`, operator);
    const version = (current.body as { version: number }).version;
    const saved = await app.call('PUT', `/settings/${module}`, {
      ...operator,
      body: { version, values },
    });
    expect(saved.status).toBe(200);
  };
  await save('brapi.client', { baseUrl: mock.url });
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
  const list = async (path: string) => {
    const reply = await app.call('GET', path, reader);
    return { ...reply, answer: reply.body as ListAnswer };
  };
  return { app, mock, operator, reader, save, recheck, list };
}

describe('the lists', () => {
  it.each(['minimal', 'mira-0.6.0'])('answer from the %s set (contract)', async (set) => {
    const { list, mock } = await start(set);
    const fixture = mock.fixtures.entities;
    for (const [path, entity] of [
      ['/programs', 'programs'],
      ['/trials', 'trials'],
      ['/studies', 'studies'],
      ['/locations', 'locations'],
    ] as const) {
      const { status, answer } = await list(path);
      expect(status, path).toBe(200);
      expect(answer.metadata.totalCount, path).toBe(fixture[entity]!.length);
    }
  });

  it('find a study by location: the facet counts, filters, and every location has its point or none', async () => {
    const { list } = await start('mira-0.6.0');
    const studies = (await list('/studies')).answer;
    const location = studies.facets.find((facet) => facet.id === 'location')!.options[0]!;
    const filtered = (await list(`/studies?f.location=${encodeURIComponent(location.value)}`))
      .answer;
    expect(filtered.metadata.totalCount).toBe(location.count);
    expect(filtered.result.every((row) => row.locationName === location.label)).toBe(true);
    // MIRA has no GET seasons: no season facet.
    expect(studies.seasons).toBe(false);
    expect(studies.facets.map((facet) => facet.id)).not.toContain('season');
    const locations = (await list('/locations')).answer;
    expect(locations.result.every((row) => row.coordinates !== undefined)).toBe(true);
  });

  it('are refused to a caller without brapi.core.read, and to nobody signed in', async () => {
    const { app, operator } = await start();
    expect((await app.call('GET', '/studies', operator)).status).toBe(403);
    expect((await app.call('GET', '/studies')).status).toBe(401);
  });

  it.each([
    '/studies?f.colour=red',
    '/studies?sort=colour',
    '/studies?f.location=has%20space',
    '/studies?pageSize=101',
    '/trials?f.season=2024',
  ])('answer 422 for %s', async (path) => {
    const { list } = await start();
    expect((await list(path)).status).toBe(422);
  });
});

describe('capability gating', () => {
  it.each(['GET programs', 'GET trials', 'GET studies', 'GET locations', 'GET studytypes'])(
    'without %s the module disappears',
    async (call) => {
      const { list, mock, recheck, app, reader } = await start();
      expect((await list('/studies')).status).toBe(200);
      mock.switches.calls[call] = false;
      await recheck();
      for (const path of ['/programs', '/trials', '/studies', '/locations'])
        expect((await list(path)).status, path).toBe(404);
      const navigation = (await app.call('GET', '/ui/navigation', reader)).body as {
        nav: { path: string }[];
      };
      expect(navigation.nav.map((entry) => entry.path)).not.toContain('/studies');
    },
  );

  it('without GET seasons only the season facet goes', async () => {
    const { list, mock, recheck } = await start();
    const before = (await list('/studies')).answer;
    expect(before.seasons).toBe(true);
    expect(before.facets.find((facet) => facet.id === 'season')!.options.length).toBeGreaterThan(0);
    mock.switches.calls['GET seasons'] = false;
    await recheck();
    const after = (await list('/studies')).answer;
    expect(after.seasons).toBe(false);
    expect(after.facets.map((facet) => facet.id)).not.toContain('season');
    expect(after.metadata.totalCount).toBe(before.metadata.totalCount);
  });
});

interface StudyAnswer {
  studyDbId: string;
  studyName: string | null;
  trial: { trialDbId: string } | null;
  program: { programDbId: string; programName: string | null } | null;
  location: { locationDbId: string; coordinates: unknown } | null;
  documentationURL: string | null;
  sections: { id: string; component: string }[];
}

const studyPath = (id: string) => `/studies/${encodeURIComponent(id)}`;

describe('the study page', () => {
  it.each([
    // `minimal` offers the single-item calls, `mira-0.6.0` does not: the filtered lists stand in.
    ['minimal', 'study-1', 'GET studies/study-1'],
    ['mira-0.6.0', undefined, 'GET studies'],
  ])('reads a study from the %s set (contract)', async (set, given, firstCall) => {
    const { list, mock } = await start(set);
    const id = given ?? (mock.fixtures.entities.studies![0] as { studyDbId: string }).studyDbId;
    const page = await list(studyPath(id));
    expect(page.status).toBe(200);
    const study = page.body as StudyAnswer;
    expect(study.studyDbId).toBe(id);
    expect(study.trial?.trialDbId).toBeTruthy();
    expect(study.program?.programDbId).toBeTruthy();
    expect(study.sections.map((section) => section.id)).toEqual([
      'brapi.core.variables',
      'brapi.core.units',
    ]);
    const asked = mock.requests.map((request) => `${request.method} ${request.path}`);
    expect(asked[0]).toBe(firstCall);
    for (const part of ['variables', 'units'])
      expect((await list(`${studyPath(id)}/${part}`)).status, part).toBe(200);
  });

  it('counts the units per level, links only http addresses, and says when a study is unknown', async () => {
    const { list } = await start();
    const study = (await list(studyPath('study-4'))).body as StudyAnswer;
    expect(study.location).toMatchObject({ locationDbId: 'loc:3 (greenhouse)', coordinates: null });
    expect(study.documentationURL).toBeNull(); // `javascript:` in the fixture
    expect((await list(`${studyPath('study-4')}/units`)).body).toEqual({
      total: 6,
      levels: [
        { level: 'plant', count: 3 },
        { level: 'plot', count: 2 },
        { level: null, count: 1 },
      ],
    });
    const unknown = await list(studyPath('no-such-study'));
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ type: 'study-not-found' });
  });

  it('is refused to a caller without brapi.core.read, and to nobody signed in', async () => {
    const { app, operator } = await start();
    for (const path of [
      '/studies/study-1',
      '/studies/study-1/variables',
      '/studies/study-1/units',
    ]) {
      expect((await app.call('GET', path, operator)).status, path).toBe(403);
      expect((await app.call('GET', path)).status, path).toBe(401);
    }
  });

  it('answers 422 for an identifier longer than any BrAPI server would give', async () => {
    const { list } = await start();
    expect((await list(studyPath('x'.repeat(201)))).status).toBe(422);
  });

  it.each([
    ['GET variables', 'brapi.core.variables', 'variables'],
    ['GET observationunits', 'brapi.core.units', 'units'],
  ])('without %s only its section goes', async (call, section, part) => {
    const { list, mock, recheck } = await start();
    mock.switches.calls[call] = false;
    await recheck();
    const study = (await list(studyPath('study-1'))).body as StudyAnswer;
    const ids = study.sections.map((entry) => entry.id);
    expect(ids).not.toContain(section);
    expect(ids).toHaveLength(1);
    expect((await list(`${studyPath('study-1')}/${part}`)).status).toBe(404);
  });

  it('answers a busy server on the study page as 503, not 500', async () => {
    const { list, mock } = await start();
    mock.switches.refuse = { status: 429, retryAfterSeconds: 30, count: 10 };
    const busy = await list(studyPath('study-1'));
    expect(busy.status).toBe(503);
    expect(busy.body).toMatchObject({ type: 'brapi-busy' });
  });
});

describe('BrAPI failures', () => {
  it('answers a busy server as 503 with Retry-After', async () => {
    const { list, mock } = await start();
    mock.switches.refuse = { status: 429, retryAfterSeconds: 120, count: 10 };
    const busy = await list('/programs');
    expect(busy.status).toBe(503);
    expect(busy.body).toMatchObject({ type: 'brapi-busy' });
    expect(Number(busy.res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('answers a failing server as 502, never 500 and never with its body', async () => {
    const { list, mock } = await start();
    mock.switches.refuse = { status: 500, count: 10 };
    const down = await list('/locations');
    expect(down.status).toBe(502);
    expect(down.body).toMatchObject({ type: 'brapi-unavailable' });
    expect(JSON.stringify(down.body)).not.toContain('Refused by a switch');
  });

  it('says a list is over the catalogue limit instead of cutting it', async () => {
    const { list, save } = await start();
    await save('brapi.core', { catalogueLimit: 2 });
    await new Promise((resolve) => setTimeout(resolve, 5_100)); // the settings cache of another module's process
    const over = await list('/studies');
    expect(over.status).toBe(409);
    expect(over.body).toMatchObject({ type: 'brapi-list-too-large' });
  }, 15_000);
});
