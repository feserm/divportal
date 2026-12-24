import { admin, expect, navSection, signInThroughPage, test } from '../support/fixtures.ts';
import { connectSmokeServer } from './connect.ts';

// The smoke test (DivPortal ADR-0005, section 11): the journey "find a study by location and open it" against a real
// BrAPI server, the official BrAPI test server in the nightly workflow. It runs only in `pnpm test:smoke`, never on a
// pull request. The test server is a shared, writable sandbox, so the journey assumes nothing about its data: the
// first location with a study, the first of its studies. A failure is retried once.

test.describe.configure({ retries: 1 });

test('find a study by location and open it, on a real BrAPI server', async ({ page, at }) => {
  await signInThroughPage(page, at, admin);
  await connectSmokeServer(page, at);

  await (await navSection(page, 'Explore')).getByRole('link', { name: 'Locations' }).click();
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
