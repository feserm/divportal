import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';
import type { StackBrapi } from './support/stack.ts';

// M2 (DivPortal ADR-0004, Gate 1): the operator connects the BrAPI server. The stack `brapi` runs the full profile
// plus `test.gating` (requires `GET studies`) and a brapi-mock with the recorded MIRA 0.6.0 set. Before a server is
// set, the module is unavailable; after the operator enters the address and the token and checks, the page lists
// MIRA's 16 calls and the module is on.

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
