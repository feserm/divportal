// brapi.phenotyping through the whole pipeline over real Postgres, with brapi-mock as the BrAPI server (DivPortal
// ADR-0009): the variables and the trial results against both fixture sets, `POST search/*` or a filtered `GET`, who
// may read them, invalid input, capability gating, the bound of a view, and BrAPI failures answered as problems,
// never a 500.
import { startBrapiMock, type StartedMock } from '@divportal/brapi-mock';
import { TOKEN_SECRET } from '@divportal/brapi-client/public';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { VARIABLE_SECTION_ID, variableSectionModule } from './testing/gating-fixture.ts';
import { useIdentityApp } from './testing/identity-app.ts';

const TOKEN = 'brapi-phenotyping-test-token-41d9';
const OPERATOR = [
  'core.settings.read',
  'core.settings.write',
  'core.settings.secret.write',
  'brapi.client.check',
];
const MIRA_TRIAL = '6dfc89a4-0e2b-58d9-8f91-889443a6ea20';

const harness = useIdentityApp();
const mocks: Record<string, StartedMock> = {};
beforeAll(async () => {
  for (const set of ['minimal', 'mira-0.6.0'])
    mocks[set] = await startBrapiMock({ fixtures: set, token: TOKEN });
});
afterEach(() => Object.values(mocks).forEach((mock) => mock.reset()));
afterAll(() => Promise.all(Object.values(mocks).map((mock) => mock.close())));

type Cell = { value: string; number: number | null; points: number; several: boolean } | null;
interface Results {
  metadata: { totalCount: number };
  level: string | null;
  levels: { levelName: string; units: number }[];
  relationshipLevels: string[];
  columns: { observationVariableDbId: string; fellBack: boolean }[];
  result: {
    key: string;
    germplasmDbId: string | null;
    units: number;
    levels: Record<string, string | null>;
    cells: Record<string, Cell>;
  }[];
  facets: { id: string; options: { value: string; count: number }[] }[];
  observations: number;
}

/** A deployment connected to `set`, its operator, and a reader who holds the role `user`. */
async function start(set = 'minimal', extra: { germplasm?: boolean; section?: boolean } = {}) {
  const mock = mocks[set]!;
  const app = await harness.start({
    permissions: OPERATOR,
    ...(extra.germplasm ? { brapiGermplasm: true } : {}),
    ...(extra.section
      ? {
          extraModules: [
            {
              id: 'test.variable-section',
              manifest: variableSectionModule,
              requires: ['@divportal/brapi-phenotyping', '@divportal/core-authz'],
            },
          ],
        }
      : {}),
    brapiClient: { env: { BRAPI_PRIVATE_HOSTS: '127.0.0.1' } },
    brapiCore: { memoMs: 0 },
    brapiPhenotyping: { memoMs: 0 },
  });
  const operator = await app.signedIn('operator');
  const reader = await app.signedIn('reader', { roles: ['user'] });
  const configure = async (module: string, values: Record<string, unknown>) => {
    const current = await app.call('GET', `/settings/${module}`, operator);
    const version = (current.body as { version: number }).version;
    const saved = await app.call('PUT', `/settings/${module}`, {
      ...operator,
      body: { version, values },
    });
    expect(saved.status).toBe(200);
  };
  // A results view reads more than the default burst of 5; the test is about the reads, not the budget.
  await configure('brapi.client', {
    baseUrl: mock.url,
    rate: { perMinute: 6000, burst: 100 },
  });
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
  const get = (path: string) => app.call('GET', path, reader);
  const results = async (path: string) => {
    const reply = await get(path);
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    return reply.body as Results;
  };
  const asked = () => mock.requests.map((request) => `${request.method} ${request.path}`);
  return { app, mock, operator, reader, recheck, get, results, asked, configure };
}

describe('the variables', () => {
  it('lists, filters and shows a variable with its scale and ontology links (contract, minimal)', async () => {
    const { get } = await start();
    const all = await get('/variables?pageSize=100');
    expect(all.status).toBe(200);
    const body = all.body as {
      metadata: { totalCount: number };
      facets: { id: string; options: { value: string }[] }[];
    };
    expect(body.metadata.totalCount).toBe(10);
    expect(
      body.facets
        .find((f) => f.id === 'dataType')!
        .options.map((o) => o.value)
        .sort(),
    ).toEqual(['Code', 'Date', 'Duration', 'Nominal', 'Numerical', 'Ordinal', 'Text']);
    const ordinal = await get('/variables?f.dataType=Ordinal');
    expect((ordinal.body as { metadata: { totalCount: number } }).metadata.totalCount).toBe(1);

    const one = await get('/variables/var-3');
    expect(one.status).toBe(200);
    const variable = one.body as {
      dataType: string;
      trait: {
        pui: { href: string | null };
        ontology: { links: { text: string; href: string | null }[] };
      };
      documentation: { text: string; href: string | null };
    };
    expect(variable.dataType).toBe('Numerical');
    expect(variable.trait.pui.href).toBe('https://bioregistry.io/TO:0000207');
    // Only http(s) and DOIs become links; a CURIE and a `javascript:` address stay text.
    expect(variable.trait.ontology.links.map((link) => link.href)).toContain(null);
    expect(variable.documentation.href).toBeNull();
    expect((await get('/variables/var-404')).status).toBe(404);
  });

  it('reads a variable from the filtered list without the single-item call (mira-0.6.0)', async () => {
    const { get, mock, recheck, asked } = await start('mira-0.6.0');
    mock.switches.calls['GET variables/{observationVariableDbId}'] = false;
    await recheck();
    const one = await get('/variables/7da1073e-1376-55ea-918b-e984f137499a');
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({ observationVariableName: 'Plant_Height' });
    expect(asked()).toEqual(['GET variables']);
  });
});

describe('the trial results', () => {
  it('reads each study with POST search/*, one level at a time, sorted by a variable (contract, minimal)', async () => {
    const { results, mock, get } = await start();
    const trials = (await get('/results/trials')).body as {
      result: { trialDbId: string; studies: { studyDbId: string }[] }[];
    };
    expect(trials.result.find((t) => t.trialDbId === 'trial-3')!.studies).toHaveLength(2);
    mock.requests.length = 0;

    const view = await results('/trials/trial-3/results?sort=v.var-10&dir=desc&pageSize=100');
    // Plots outnumber plants: the plot level is the default, and plants are not mixed in.
    expect(view.level).toBe('plot');
    expect(view.levels).toEqual([
      { levelName: 'plot', units: 21 },
      { levelName: 'plant', units: 2 },
    ]);
    expect(view.metadata.totalCount).toBe(21);
    expect(view.relationshipLevels).toEqual(['field', 'rep', 'block']);
    // 9.4 first; `NA`, `1,5` and the missing value sort last.
    expect(view.result.slice(0, 2).map((row) => row.cells['var-10']?.value)).toEqual([
      '9.4',
      '9.0',
    ]);
    expect(view.result.at(-1)!.cells['var-10']?.number ?? null).toBeNull();
    // The series of plot 1: two values at the latest moment, their mean.
    const plot1 = view.result.find((row) => row.key === 'study-5-plot-1')!;
    expect(plot1.levels).toMatchObject({ rep: '1', block: 'B1' });
    expect(plot1.cells['var-3']).toMatchObject({ number: 61, several: true });

    const bodies = mock.requests.filter((r) => r.method === 'POST').map((r) => [r.path, r.body]);
    expect(bodies).toEqual(
      expect.arrayContaining([
        ['search/observationunits', expect.objectContaining({ studyDbIds: ['study-5'] })],
        ['search/observations', expect.objectContaining({ studyDbIds: ['study-6'] })],
      ]),
    );
  });

  it('gives the mean of a germplasm over its units and studies', async () => {
    const { results } = await start();
    const view = await results(
      '/trials/trial-3/results?rows=germplasm&cols=var-10&sort=v.var-10&dir=desc',
    );
    const [first, second] = view.result;
    // germ-001: 9.0, 9.4 (study-5) and 8.8 (study-6).
    expect(first).toMatchObject({ germplasmDbId: 'germ-001', units: 3 });
    expect(first!.cells['var-10']!.number).toBeCloseTo(9.0667, 4);
    // germ-002: 8.0, NA and 7.9; `NA` is not a number and does not count.
    expect(second).toMatchObject({ germplasmDbId: 'germ-002', units: 3 });
    expect(second!.cells['var-10']).toMatchObject({ number: 7.95, points: 2 });
  });

  it('narrows to one study before reading, and filters on the frame', async () => {
    const { results, asked } = await start();
    const view = await results('/trials/trial-3/results?f.study=study-6');
    expect(view.metadata.totalCount).toBe(6);
    expect(asked().filter((call) => call.startsWith('POST'))).toEqual([
      'POST search/observationunits',
      'POST search/observations',
    ]);
  });

  it('reads MIRA time series, the latest value by default (contract, mira-0.6.0)', async () => {
    const { results } = await start('mira-0.6.0');
    const view = await results(`/trials/${MIRA_TRIAL}/results?pageSize=100`);
    expect(view).toMatchObject({ level: 'Plant', observations: 2037 });
    expect(view.metadata.totalCount).toBe(24);
    expect(view.columns).toHaveLength(4);
    const heights = view.result
      .map((row) => row.cells['7da1073e-1376-55ea-918b-e984f137499a'])
      .filter((cell) => cell !== null);
    expect(heights.length).toBeGreaterThan(0);
    expect(heights.every((cell) => cell!.points >= 1)).toBe(true);
    // `mean` does not fit Tassel (nominal): it falls back to `last`, and the column says so.
    const mean = await results(`/trials/${MIRA_TRIAL}/results?agg=mean`);
    expect(mean.columns.filter((column) => column.fellBack)).toHaveLength(1);
  });

  it('falls back to filtered GETs without the searches (mira-0.6.0)', async () => {
    const { results, mock, recheck } = await start('mira-0.6.0');
    mock.switches.calls['POST search/observationunits'] = false;
    mock.switches.calls['POST search/observations'] = false;
    await recheck();
    const view = await results(`/trials/${MIRA_TRIAL}/results`);
    expect(view.observations).toBe(2037);
    const reads = mock.requests.filter((r) => r.path === 'observations');
    expect(reads.length).toBe(3);
    expect(reads.every((r) => r.method === 'GET' && r.query.studyDbId)).toBe(true);
  });

  it('refuses a view over the bound with each study, never a part of it', async () => {
    const { get, configure } = await start('mira-0.6.0');
    await configure('brapi.phenotyping', { resultsLimit: 1000 });
    const refused = await get(`/trials/${MIRA_TRIAL}/results`);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      type: 'results-too-large',
      limits: { observations: 1000 },
    });
    expect((refused.body as { studies: unknown[] }).studies).toHaveLength(3);
  });
});

interface DistributionAnswer {
  summary: { n: number; missing: number; notNumeric: number; median: number | null } | null;
  groups: { key: string; box: { outliers: unknown[] } | null }[];
  histogram: { count: number; highlighted: boolean }[];
  extremes: {
    top: { germplasmDbId: string | null; rank: number; mean: number }[];
    bottom: { germplasmDbId: string | null; rank: number }[];
    withoutValue: number;
  } | null;
  categories: { value: string; count: number; inScale: boolean }[] | null;
  dates: { first: string; last: string } | null;
  overTime: { days: string[]; lines: { kind: string }[] } | null;
}

describe('the distribution of a variable', () => {
  const path = (variable: string, query = '') =>
    `/trials/trial-3/results/variables/${variable}${query}`;

  it('summarises a numerical variable and ranks the accessions, ties at place 10 included', async () => {
    const { get } = await start();
    const reply = await get(path('var-10'));
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const answer = reply.body as DistributionAnswer;
    // 21 plots: 17 numbers, `NA` and `1,5` are not numbers, two plots have no value.
    expect(answer.summary).toMatchObject({ n: 17, notNumeric: 2, missing: 2 });
    expect(answer.groups.map((group) => group.key)).toEqual(['study-5', 'study-6']);
    expect(answer.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(17);
    expect(answer.histogram.some((bin) => bin.highlighted)).toBe(true);
    const { top, bottom, withoutValue } = answer.extremes!;
    // germ-001: 9.0 and 9.4 in study-5, 8.8 in study-6.
    expect(top[0]).toMatchObject({ germplasmDbId: 'germ-001', rank: 1 });
    expect(top[0]!.mean).toBeCloseTo(9.0667, 4);
    // Three accessions share place 10 (4.0, 4 and 4.00): twelve are shown.
    expect(top).toHaveLength(12);
    expect(top.slice(9).map((entry) => entry.rank)).toEqual([10, 10, 10]);
    expect(bottom.slice(0, 3).map((entry) => entry.rank)).toEqual([1, 1, 1]);
    // germ-026 has no yield.
    expect(withoutValue).toBe(1);
  });

  it("counts categories in the scale's order, gives dates, and draws a series over time", async () => {
    const { get } = await start();
    const ordinal = (await get(path('var-4'))).body as DistributionAnswer;
    expect(ordinal.summary).toBeNull();
    expect(ordinal.categories!.filter((c) => c.inScale).map((c) => c.value)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    // A value outside the scale is counted and marked.
    expect(ordinal.categories!.some((c) => !c.inScale)).toBe(true);
    const dates = (await get(path('var-7'))).body as DistributionAnswer;
    expect(dates.dates).not.toBeNull();
    const series = (await get(path('var-3', '?by=location'))).body as DistributionAnswer;
    expect(series.overTime!.days.length).toBeGreaterThan(1);
    expect(series.overTime!.lines.some((line) => line.kind === 'group')).toBe(true);
  });

  it.each([
    ['a group other than study or location', path('var-10', '?by=plot')],
    ['n outside 1–100', path('var-10', '?n=0')],
    ['a variable not observed at the level', path('var-1')],
  ])('answers 422 for %s', async (_case, url) => {
    const { get } = await start();
    expect((await get(url)).status).toBe(422);
  });
});

describe('who may read', () => {
  it('needs a session and brapi.phenotyping.read on every route', async () => {
    const { app, operator } = await start();
    for (const path of [
      '/variables',
      '/variables/var-3',
      '/results/trials',
      '/trials/trial-3/results',
      '/trials/trial-3/results/variables/var-10',
      '/studies/study-5/trait-summary',
      '/observationunits/study-5-plot-1',
      '/germplasm/germ-001/observations',
    ]) {
      expect((await app.call('GET', path, operator)).status, path).toBe(403);
      expect((await app.call('GET', path)).status, path).toBe(401);
    }
  });

  it.each([
    ['a page size over 100', '/variables?pageSize=101'],
    ['an unknown facet value form', '/variables?sort=colour'],
    ['an identifier no server gives', `/variables/${'x'.repeat(201)}`],
    ['a study of another trial', '/trials/trial-3/results?f.study=study-1'],
    ['a day without agg=at', '/trials/trial-3/results?at=2023-06-01'],
    ['agg=at without a day', '/trials/trial-3/results?agg=at'],
    ['an unknown variable column', '/trials/trial-3/results?cols=var-404'],
    ['an unknown level', '/trials/trial-3/results?level=leaf'],
  ])('answers 422 for %s', async (_case, path) => {
    const { get } = await start();
    expect((await get(path)).status).toBe(422);
  });

  it('answers 404 for a trial or a study the server does not have', async () => {
    const { get } = await start();
    expect((await get('/trials/trial-404/results')).status).toBe(404);
    expect((await get('/studies/study-404/trait-summary')).status).toBe(404);
    expect((await get('/observationunits/unit-404')).status).toBe(404);
  });

  it('answers 422 for a unit DbId no server gives', async () => {
    const { get } = await start();
    expect((await get(`/observationunits/${'x'.repeat(201)}`)).status).toBe(422);
  });
});

interface UnitAnswer {
  observationUnitName: string | null;
  study: { studyDbId: string } | null;
  trial: { trialDbId: string } | null;
  germplasm: { germplasmDbId: string; germplasmPUI?: string | null } | null;
  germplasmPages: boolean;
  position: { point: { latitude: number; longitude: number } | null };
  levels: {
    levelName: string;
    levelCode: string | null;
    observationUnitDbId: string | null;
    own: boolean;
  }[];
  variables: {
    observationVariableDbId: string;
    observations: { time: number | null; value: string }[];
  }[];
}

describe('the observation unit page', () => {
  it('shows a plant with its own level first, its relationships by order, its observations and its PUI (contract, minimal)', async () => {
    const { get } = await start('minimal', { germplasm: true });
    const reply = await get('/observationunits/study-5-plot-1-plant-1');
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const unit = reply.body as UnitAnswer;
    expect(unit.study?.studyDbId).toBe('study-5');
    expect(unit.trial?.trialDbId).toBe('trial-3');
    expect(unit.levels.map((l) => `${l.levelName}:${l.levelCode}`)).toEqual([
      'plant:1',
      'field:A',
      'rep:1',
      'block:B1',
      'plot:1',
    ]);
    expect(unit.levels[0]!.own).toBe(true);
    expect(unit.levels.at(-1)!.observationUnitDbId).toBe('study-5-plot-1');
    expect(unit.germplasmPages).toBe(true);
    expect(unit.germplasm?.germplasmPUI).toMatch(/^https?:|^doi:/);
  });

  it('reads a plot with its time series, sorted by time, and its position on the map', async () => {
    const { get } = await start();
    const unit = (await get('/observationunits/study-5-plot-1')).body as UnitAnswer;
    expect(unit.position.point).not.toBeNull();
    const series = unit.variables.find((v) => v.observationVariableDbId === 'var-3')!;
    expect(series.observations).toHaveLength(4);
    const times = series.observations.map((o) => o.time ?? -Infinity);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // Without brapi.germplasm there is no PUI to ask for and no germplasm page to link.
    expect(unit.germplasmPages).toBe(false);
    expect(unit.germplasm?.germplasmPUI).toBeUndefined();
  });

  it('says a germplasm has no PUI', async () => {
    const { get } = await start('minimal', { germplasm: true });
    const unit = (await get('/observationunits/study-5-plot-15')).body as UnitAnswer;
    expect(unit.germplasm?.germplasmDbId).toBe('germ-026');
    expect(unit.germplasm?.germplasmPUI).toBeNull();
  });

  it('reads a MIRA plant with its time series (contract, mira-0.6.0)', async () => {
    const { get, results } = await start('mira-0.6.0');
    const view = await results(`/trials/${MIRA_TRIAL}/results`);
    const unitId = view.result[0]!.key;
    const unit = (await get(`/observationunits/${encodeURIComponent(unitId)}`)).body as UnitAnswer;
    expect(unit.levels.some((l) => l.levelName === 'rep')).toBe(true);
    expect(Math.max(...unit.variables.map((v) => v.observations.length))).toBeGreaterThan(10);
  });
});

describe('the trait summary of a study', () => {
  it('summarises each variable observed in the study, the latest value per unit', async () => {
    const { get } = await start();
    const response = await get('/studies/study-5/trait-summary');
    expect(response.status).toBe(200);
    const body = response.body as {
      trialDbId: string;
      variables: { observationVariableDbId: string; observed: number; summary?: { n: number } }[];
    };
    expect(body.trialDbId).toBe('trial-3');
    const height = body.variables.find((v) => v.observationVariableDbId === 'var-10');
    expect(height?.summary?.n).toBeGreaterThan(0);
  });
});

describe('capability gating', () => {
  it.each(['GET variables', 'GET observationunits', 'GET observations'])(
    'without %s the module disappears',
    async (call) => {
      const { get, mock, recheck, app, reader } = await start();
      expect((await get('/variables')).status).toBe(200);
      mock.switches.calls[call] = false;
      await recheck();
      for (const path of ['/variables', '/trials/trial-3/results'])
        expect((await get(path)).status, path).toBe(404);
      const navigation = (await app.call('GET', '/ui/navigation', reader)).body as {
        nav: { path: string }[];
      };
      expect(navigation.nav.map((entry) => entry.path)).not.toContain('/variables');
    },
  );
});

describe('BrAPI failures', () => {
  it('answers a busy server as 503 with Retry-After', async () => {
    const { get, mock } = await start();
    mock.switches.refuse = { status: 429, retryAfterSeconds: 120, count: 10 };
    const busy = await get('/trials/trial-3/results');
    expect(busy.status).toBe(503);
    expect(busy.body).toMatchObject({ type: 'brapi-busy' });
    expect(Number(busy.res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('answers a failing server as 502, never 500 and never with its body', async () => {
    const { get, mock } = await start();
    mock.switches.refuse = { status: 500, count: 10 };
    const down = await get('/variables');
    expect(down.status).toBe(502);
    expect(down.body).toMatchObject({ type: 'brapi-unavailable' });
    expect(JSON.stringify(down.body)).not.toContain('Refused by a switch');
  });
});

interface GermplasmObservationsAnswer {
  observations: number;
  rows: {
    studyDbId: string;
    levelName: string | null;
    observationVariableDbId: string;
    observed: number;
    days: number;
    mean: number | null;
    perDay: { day: string; mean: number }[];
  }[];
}

describe("a germplasm's observations", () => {
  it('groups them per study, level and variable, with the mean per day (contract, minimal)', async () => {
    const { get } = await start();
    const reply = await get('/germplasm/germ-001/observations');
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const answer = reply.body as GermplasmObservationsAnswer;
    expect(answer.observations).toBeGreaterThan(0);
    const studies = new Set(answer.rows.map((row) => row.studyDbId));
    expect(studies.size).toBeGreaterThan(1);
    // study-5 has plots and plants of germ-001: they are never averaged together.
    const levels = new Set(
      answer.rows.filter((row) => row.studyDbId === 'study-5').map((row) => row.levelName),
    );
    expect(levels).toEqual(new Set(['plot', 'plant']));
    const series = answer.rows.find(
      (row) =>
        row.studyDbId === 'study-5' &&
        row.levelName === 'plot' &&
        row.observationVariableDbId === 'var-3',
    )!;
    expect(series.perDay.length).toBeGreaterThan(1);
    expect(series.days).toBe(series.perDay.length);
  });

  it("reads a MIRA plant's time series (contract, mira-0.6.0)", async () => {
    const { get } = await start('mira-0.6.0');
    const answer = (await get('/germplasm/14502d15-9a39-5cbb-84b7-42c5073eb0e7/observations'))
      .body as GermplasmObservationsAnswer;
    expect(answer.rows.length).toBeGreaterThan(0);
    expect(Math.max(...answer.rows.map((row) => row.perDay.length))).toBeGreaterThan(10);
  });

  it('answers 422 for an impossible DbId', async () => {
    const { get } = await start();
    expect((await get(`/germplasm/${'x'.repeat(201)}/observations`)).status).toBe(422);
  });
});

describe('the registry variable.section', () => {
  const ids = (body: unknown) => (body as { sections: { id: string }[] }).sections.map((s) => s.id);
  const MIRA_VARIABLE = '7da1073e-1376-55ea-918b-e984f137499a';

  it('shows a section while its call is offered, and hides only the section without it', async () => {
    const { get, mock, recheck } = await start('mira-0.6.0', { section: true });
    expect(ids((await get(`/variables/${MIRA_VARIABLE}`)).body)).toEqual([VARIABLE_SECTION_ID]);

    // Without its optional call, only the section disappears; the page still answers.
    mock.switches.calls['GET variables/{observationVariableDbId}'] = false;
    await recheck();
    const page = await get(`/variables/${MIRA_VARIABLE}`);
    expect(page.status).toBe(200);
    expect(ids(page.body)).toEqual([]);
  });
});

describe('selection keys', () => {
  it('gives each row its PUI, and with keys=all every matching germplasm once', async () => {
    const { get } = await start('minimal', { germplasm: true });
    const reply = await get('/trials/trial-3/results?rows=units&pageSize=5&keys=all');
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const view = reply.body as {
      result: { germplasmDbId: string | null; germplasmPUI?: string | null }[];
      keys: { items: { germplasmDbId: string; germplasmPUI?: string | null }[]; total: number };
    };
    expect(view.result).toHaveLength(5);
    expect(view.result.every((row) => row.germplasmPUI !== undefined)).toBe(true);
    const ids = view.keys.items.map((item) => item.germplasmDbId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(view.keys.total).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(5);
    // germ-026 has no PUI: it is kept, marked by `null`.
    expect(
      view.keys.items.find((item) => item.germplasmDbId === 'germ-026')?.germplasmPUI,
    ).toBeNull();
  });

  it('leaves the PUI out when brapi.germplasm is not there to ask', async () => {
    const { results } = await start();
    const view = await results('/trials/trial-3/results?pageSize=5');
    expect(view.result.every((row) => !('germplasmPUI' in row))).toBe(true);
  });
});
