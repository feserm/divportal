import { admin, expect, signInThroughPage, test } from '../support/fixtures.ts';

// The smoke test (DivPortal ADR-0005, section 11): the journey "find a study by location and open it" against a real
// BrAPI server, the official BrAPI test server in the nightly workflow. It runs only in `pnpm test:smoke`, never on a
// pull request. The test server is a shared, writable sandbox, so the journey assumes nothing about its data: the
// first location with a study, the first of its studies. A failure is retried once.

test.describe.configure({ retries: 1 });

test('find a study by location and open it, on a real BrAPI server', async ({ page, at }) => {
  const url = process.env.SMOKE_BRAPI_URL;
  if (!url)
    throw new Error(
      'SMOKE_BRAPI_URL is not set: pnpm test:smoke needs the address of a BrAPI server.',
    );
  await signInThroughPage(page, at, admin);

  // The operator connects the server (a token, if any, was stored by the stack with `set-secret`).
  await page.goto(at('/admin/brapi'));
  await page.getByLabel('Base URL').fill(url);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The connection was saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(
    page.getByTestId('brapi-calls').locator('tbody tr').first(),
    'the BrAPI server did not answer /serverinfo',
  ).toBeVisible({ timeout: 60_000 });

  await page.getByRole('link', { name: 'Locations' }).click();
  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible();
  const withStudies = page
    .getByRole('table', { name: 'Locations' })
    .getByRole('link', { name: /^\d+ stud(y|ies)$/ })
    .first();
  await expect(withStudies, 'no location of the server has a study').toBeVisible({
    timeout: 60_000,
  });
  await withStudies.click();

  await expect(page.getByRole('heading', { name: 'Studies', level: 1 })).toBeVisible();
  const study = page.getByRole('table', { name: 'Studies' }).locator('tbody a').first();
  await expect(study).toBeVisible({ timeout: 60_000 });
  const name = (await study.innerText()).trim();
  await study.click();

  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole('region', { name: 'About this study' })).toBeVisible();
});
