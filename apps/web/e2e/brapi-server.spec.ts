import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';
import type { StackBrapi } from './support/stack.ts';

// M2 (DivPortal ADR-0004, Gate 1): the operator connects the BrAPI server. The stack `brapi` runs the full profile
// plus `test.gating` (requires `GET studies`), `test.study-section` (a section of the study page) and a brapi-mock
// with the recorded MIRA 0.6.0 set. Before a server is set, the module is unavailable; after the operator enters the
// address and the token and checks, the page lists MIRA's 16 calls and the module is on.
//
// M3 (DivPortal ADR-0005): on the connected server, a researcher finds a study by its location and opens it. The
// tests run in order: the second needs the server the first connected.

test.describe.configure({ mode: 'serial' });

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
  await page.getByRole('link', { name: 'Locations' }).click();

  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible();
  // The map of every listed location, drawn on the bundled outline; the table is its text alternative.
  await expect(page.getByRole('img', { name: 'Map of the locations' })).toBeVisible();
  const locations = page.getByRole('table', { name: 'Locations' });
  const field = locations.getByRole('row').filter({ hasText: 'IPK field site' });
  await field.getByRole('link', { name: '2 studies' }).click();

  await expect(page.getByRole('heading', { name: 'Studies', level: 1 })).toBeVisible();
  const studies = page.getByRole('table', { name: 'Studies' });
  await expect(studies.locator('tbody tr')).toHaveCount(2);
  await studies.getByRole('link', { name: 'Field Trial 2016' }).click();

  await expect(page.getByRole('heading', { name: 'Field Trial 2016', level: 1 })).toBeVisible();
  const facts = page.getByRole('region', { name: 'About this study' });
  await expect(facts.getByRole('link', { name: 'IPK field site' })).toBeVisible();
  await expect(
    facts.getByRole('link', { name: 'Phenosphere Maize Benchmark Experiment' }),
  ).toBeVisible();
  // brapi.core's two sections, then the fixture's, in the registry's order.
  const sections = page.locator('[data-section]');
  await expect(sections).toHaveCount(3);
  expect(
    await sections.evaluateAll((all) => all.map((el) => el.getAttribute('data-section'))),
  ).toEqual(['brapi.core.variables', 'brapi.core.units', 'test.study-section.fixture']);
  await expect(
    page.getByRole('table', { name: 'Variables observed' }).locator('tbody tr'),
  ).not.toHaveCount(0);
  await expect(
    page
      .locator('[data-section="brapi.core.units"]')
      .getByText('This study has 8 observation units.'),
  ).toBeVisible();
  await expect(
    page
      .locator('[data-section="test.study-section.fixture"]')
      .getByText('This study has 8 observation units.'),
  ).toBeVisible();
});
