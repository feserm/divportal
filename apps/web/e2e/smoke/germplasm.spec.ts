import { admin, expect, signInThroughPage, test } from '../support/fixtures.ts';
import { connectSmokeServer } from './connect.ts';

// The smoke test of M4 (DivPortal ADR-0006, section 11): browse the germplasm of a real BrAPI server, open one, and
// follow a study it was observed in, if it has any. The test server shows germplasm only with its public dummy-user
// token, which the nightly workflow sets. The sandbox is shared and writable, so the journey assumes nothing about its
// data: the first germplasm with a name, the first of its studies. A failure is retried once.

test.describe.configure({ retries: 1 });

test('browse the germplasm, open one, and follow a study, on a real BrAPI server', async ({
  page,
  at,
}) => {
  await signInThroughPage(page, at, admin);
  await connectSmokeServer(page, at);

  await page.goto(at('/germplasm'));
  await expect(page.getByRole('heading', { name: 'Germplasm', level: 1 })).toBeVisible();
  const first = page.getByRole('table', { name: 'Germplasm' }).locator('tbody a').first();
  await expect(first, 'the server lists no germplasm with a name').toBeVisible({
    timeout: 60_000,
  });
  const name = (await first.innerText()).trim();
  await first.click();

  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole('region', { name: 'About this germplasm' })).toBeVisible();

  const studies = page.locator('[data-section="brapi.germplasm.studies"]');
  await expect(studies.locator('table, p').first()).toBeVisible({ timeout: 60_000 });
  const study = studies.locator('tbody a').first();
  if ((await study.count()) === 0) return; // a germplasm in no study: nothing to follow
  const studyName = (await study.innerText()).trim();
  await study.click();
  await expect(page.getByRole('heading', { name: studyName, level: 1, exact: true })).toBeVisible({
    timeout: 60_000,
  });
});
