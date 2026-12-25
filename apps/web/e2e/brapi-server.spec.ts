import { admin, expect, navSection, signInThroughPage, test } from './support/fixtures.ts';
import { violations } from './support/a11y.ts';
import { journeyData } from './support/journey-data.ts';
import type { StackBrapi } from './support/stack.ts';

// M2 (DivPortal ADR-0004, Gate 1): the operator connects the BrAPI server. The stack `brapi` runs the full profile
// plus `test.gating` (requires `GET studies`), `test.study-section` (a section of the study page) and a brapi-mock
// with the recorded MIRA 0.6.0 set. Before a server is set, the module is unavailable; after the operator enters the
// address and the token and checks, the page lists MIRA's 16 calls and the module is on.
//
// M3 (DivPortal ADR-0005): on the connected server, a researcher finds a study by its location and opens it.
//
// M4 (DivPortal ADR-0006): a researcher searches an accession, opens its passport, and jumps to a study it was grown
// in; the germplasm page carries the fixture section of `test.germplasm-section`, and the study page lists the
// germplasm grown in it.
//
// M5 (DivPortal ADR-0009): a researcher opens a trial's results, picks a trait, finds the top 10 accessions and opens
// one; the variable page carries the fixture section of `test.variable-section`; the start page offers the tiles of
// brapi.core, brapi.germplasm and brapi.phenotyping. The tests run in order: the later ones need the server the first
// connected.

test.describe.configure({ mode: 'serial' });

// Every BrAPI read goes through one budget, 50 calls a minute by default (about 1.2 s a call once the burst of 5 is
// spent). A page that reads on a cold cache (a study: the study, its trial, location and program; then each section)
// can take several seconds, so those waits allow 15 s. On a cold MIRA study page the last of its 7 calls lands after
// 8 to 9 s. The start page's tiles (recent studies, trial results) spend part of the budget too.
const BRAPI_READ = { timeout: 15_000 };

function mockOfStack(): StackBrapi {
  const stacks = JSON.parse(process.env.DIVPORTAL_E2E_STACKS ?? '[]') as {
    name: string;
    brapiMock?: StackBrapi;
  }[];
  const found = stacks.find((stack) => stack.name === 'brapi')?.brapiMock;
  if (!found) throw new Error('the stack brapi has no mock BrAPI server');
  return found;
}

test('the operator enters the BrAPI server, checks it, and a module becomes available', async ({
  page,
  at,
}) => {
  const mock = mockOfStack();
  await signInThroughPage(page, at, admin);

  await page.goto(at('/admin/modules'));
  const gating = page.getByTestId('module-test.gating');
  await expect(gating.getByTestId('state')).toHaveText('Unavailable');
  await expect(page.getByTestId('brapi-status-card')).toContainText('No BrAPI server is set');
  await page.getByTestId('brapi-status-card').getByRole('link', { name: 'BrAPI server' }).click();

  await expect(page.getByRole('heading', { name: 'BrAPI server', level: 1 })).toBeVisible();
  await expect(page.getByText('No calls are known for this address yet')).toBeVisible();
  await page.getByLabel('Base URL').fill(mock.url);
  await page.getByLabel('Token', { exact: true }).fill(mock.token);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The connection was saved.')).toBeVisible();
  // The token box is emptied and the value is never shown again.
  await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
  await expect(page.getByTestId('brapi-status')).toContainText('Stored');

  await page.getByRole('button', { name: 'Check again' }).click();
  const calls = page.getByTestId('brapi-calls');
  await expect(calls.locator('tbody tr')).toHaveCount(16);
  await expect(calls).toContainText('search/germplasm');
  await expect(page.getByTestId('brapi-status')).toContainText('MIRA');
  await expect(page.content()).resolves.not.toContain(mock.token);

  await page.getByRole('link', { name: 'Which modules this makes available' }).click();
  await expect(gating.getByTestId('state')).toHaveText('On');
  await expect(page.getByTestId('brapi-status-card')).toContainText('offers 16 calls');
});

test('find a study by location and open it', async ({ page, at }) => {
  await signInThroughPage(page, at, admin);
  await (await navSection(page, 'Explore')).getByRole('link', { name: 'Locations' }).click();

  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible();
  // The map of every listed location on OpenStreetMap (ADR-0007; the tiles are stubbed), one circle per place.
  const map = page.getByRole('region', { name: 'Map of the locations' }).first();
  await expect(map.locator('path.leaflet-interactive').first()).toBeVisible();
  const locations = page.getByRole('table', { name: 'Locations' });
  const field = locations.getByRole('row').filter({ hasText: 'IPK field site' });
  await field.getByRole('link', { name: '2 studies' }).click();

  await expect(page.getByRole('heading', { name: 'Studies', level: 1 })).toBeVisible();
  const studies = page.getByRole('table', { name: 'Studies' });
  await expect(studies.locator('tbody tr')).toHaveCount(2);
  await studies.getByRole('link', { name: 'Field Trial 2016' }).click();

  await expect(page.getByRole('heading', { name: 'Field Trial 2016', level: 1 })).toBeVisible(
    BRAPI_READ,
  );
  const facts = page.getByRole('region', { name: 'About this study' });
  await expect(facts.getByRole('link', { name: 'IPK field site' })).toBeVisible();
  await expect(
    facts.getByRole('link', { name: 'Phenosphere Maize Benchmark Experiment' }),
  ).toBeVisible();
  // The sections of brapi.core, brapi.phenotyping and brapi.germplasm and the fixture's, in the registry's order.
  const sections = page.locator('[data-section]');
  await expect(sections).toHaveCount(5);
  expect(
    await sections.evaluateAll((all) => all.map((el) => el.getAttribute('data-section'))),
  ).toEqual([
    'brapi.core.variables',
    'brapi.phenotyping.trait-summary',
    'brapi.core.units',
    'brapi.germplasm.in-study',
    'test.study-section.fixture',
  ]);
  await expect(
    page.getByRole('table', { name: 'Variables observed' }).locator('tbody tr'),
  ).not.toHaveCount(0, BRAPI_READ);
  await expect(
    page
      .locator('[data-section="brapi.core.units"]')
      .getByText('This study has 8 observation units.'),
  ).toBeVisible(BRAPI_READ);
  await expect(
    page
      .locator('[data-section="test.study-section.fixture"]')
      .getByText('This study has 8 observation units.'),
  ).toBeVisible(BRAPI_READ);
});

test('a researcher searches an accession, opens its passport, and jumps to a study it was grown in', async ({
  page,
  at,
}) => {
  await signInThroughPage(page, at, admin);
  await page.goto(at('/'));
  await (
    await navSection(page, 'Explore')
  )
    .getByRole('link', { name: 'Germplasm', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Germplasm', level: 1 })).toBeVisible();

  // Search is exact (ADR-0006, section 2): the accession number as written.
  await page.getByLabel('Name, accession number or PUI').fill('ZEA 324');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const results = page.getByRole('table', { name: 'Germplasm' });
  await expect(results.locator('tbody tr')).toHaveCount(1);
  await results.getByRole('link', { name: 'ZEA 324' }).click();

  await expect(page.getByRole('heading', { name: 'ZEA 324', level: 1 })).toBeVisible(BRAPI_READ);
  await expect(page.getByLabel('Permanent unique identifier (PUI)')).toHaveValue(
    'https://doi.org/10.25642/IPK/GBIS/33799',
  );
  // brapi.germplasm's passport and studies, brapi.phenotyping's observations, then the fixture's section, in the
  // registry's order.
  const sections = page.locator('[data-section]');
  await expect(sections).toHaveCount(4);
  expect(
    await sections.evaluateAll((all) => all.map((el) => el.getAttribute('data-section'))),
  ).toEqual([
    'brapi.germplasm.passport',
    'brapi.germplasm.studies',
    'brapi.phenotyping.germplasm-observations',
    'test.germplasm-section.fixture',
  ]);
  const passport = page.getByRole('region', { name: 'Passport (MCPD)' });
  await expect(passport.getByText("Lady's Fingers")).toBeVisible(BRAPI_READ);

  const studies = page.getByRole('table', { name: 'Studies' }).first();
  await expect(studies.locator('tbody tr')).toHaveCount(2, BRAPI_READ);
  await studies.getByRole('link', { name: 'Field Trial 2019' }).click();

  await expect(page.getByRole('heading', { name: 'Field Trial 2019', level: 1 })).toBeVisible(
    BRAPI_READ,
  );
  const grown = page.getByRole('table', { name: 'Germplasm in this study' });
  await expect(grown.getByRole('link', { name: 'ZEA 324' })).toBeVisible(BRAPI_READ);
});

test('open a trial, pick a trait, find the top 10 accessions, open one', async ({ page, at }) => {
  const journey = journeyData(mockOfStack().fixtures);
  await signInThroughPage(page, at, admin);
  await page.goto(at('/'));
  await (await navSection(page, 'Explore')).getByRole('link', { name: 'Trial results' }).click();
  await page.getByRole('link', { name: journey.trialName }).click(BRAPI_READ);
  await expect(page.getByRole('heading', { name: journey.trialName, level: 1 })).toBeVisible(
    BRAPI_READ,
  );

  // The trait: its distribution, with the top 10 accessions by their mean.
  await page
    .getByRole('navigation', { name: 'Distribution of a variable' })
    .getByRole('link', { name: journey.variableName })
    .click();
  await expect(page.getByRole('heading', { name: journey.variableName, level: 1 })).toBeVisible(
    BRAPI_READ,
  );
  const top = page.getByRole('table', { name: 'Top 10' });
  const accessions = top.getByRole('rowheader');
  await expect(accessions.first()).toBeVisible(BRAPI_READ);
  expect(await accessions.count()).toBeGreaterThan(0);
  expect(await accessions.count()).toBeLessThanOrEqual(10);

  // Select them for later (ADR-0009, section 7): the bar counts what has a germplasm.
  await page
    .getByRole('button', { name: /^Select these \d+$/ })
    .first()
    .click();
  await expect(page.getByRole('region', { name: 'Selected germplasm' })).toContainText(
    'germplasm selected',
  );

  const first = accessions.first().getByRole('link');
  const name = (await first.innerText()).trim();
  await first.click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible(BRAPI_READ);
  await expect(
    page.locator('[data-section="brapi.phenotyping.germplasm-observations"]').getByRole('table'),
  ).toBeVisible(BRAPI_READ);
});

test('a variable page carries the sections of variable.section', async ({ page, at }) => {
  const journey = journeyData(mockOfStack().fixtures);
  await signInThroughPage(page, at, admin);
  await page.goto(at('/variables'));
  await page.getByRole('link', { name: journey.variableName }).click(BRAPI_READ);
  await expect(page.getByRole('heading', { name: journey.variableName, level: 1 })).toBeVisible(
    BRAPI_READ,
  );
  await expect(page.locator('[data-section="test.variable-section.fixture"]')).toBeVisible();
});

test('the start page offers the tiles of the BrAPI modules', async ({ page, at }) => {
  const journey = journeyData(mockOfStack().fixtures);
  await signInThroughPage(page, at, admin);
  await page.goto(at('/'));
  const tile = (name: string) => page.getByRole('region', { name });
  await expect(tile('Recent studies').getByRole('listitem').first()).toBeVisible(BRAPI_READ);
  await expect(tile('Find germplasm').getByRole('searchbox')).toBeVisible();
  await expect(tile('Trial results').getByRole('link', { name: journey.trialName })).toBeVisible(
    BRAPI_READ,
  );
  await expect(tile('Your selection')).toContainText('Nothing selected yet');
  expect(await violations(page)).toEqual([]);

  await tile('Find germplasm').getByRole('searchbox').fill('ZEA 324');
  await tile('Find germplasm').getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/germplasm\?q=ZEA%20324$/);
});
