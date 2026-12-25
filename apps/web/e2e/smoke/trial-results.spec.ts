import { admin, expect, navSection, signInThroughPage, test } from '../support/fixtures.ts';
import { connectSmokeServer } from './connect.ts';

// The smoke test of M5 (DivPortal ADR-0009, section 12): "open a trial, pick a trait, find the top accessions, open
// one" against a real BrAPI server, the official BrAPI test server in the nightly workflow (its public dummy-user
// token). The sandbox is shared and writable, so the journey assumes nothing about its data: it tries the trials in the
// list that have studies, and their variables in order, until a distribution has extremes, then opens the first
// accession. A failure is
// retried once. It runs only in `pnpm test:smoke`, never on a pull request.

test.describe.configure({ retries: 1 });

const SLOW = { timeout: 60_000 };
const MOST_TRIALS = 10;
const MOST_VARIABLES = 5;

test('open a trial, pick a trait, find the top accessions and open one, on a real BrAPI server', async ({
  page,
  at,
}) => {
  test.setTimeout(600_000);
  await signInThroughPage(page, at, admin);
  await connectSmokeServer(page, at);

  await (await navSection(page, 'Explore')).getByRole('link', { name: 'Trial results' }).click();
  await expect(page.getByRole('heading', { name: 'Trial results', level: 1 })).toBeVisible();
  const table = page.getByRole('table', { name: 'Trial results' });
  await expect(table.locator('tbody a').first(), 'the server lists no trial').toBeVisible(SLOW);
  // The sandbox holds many trials without studies: show them all and keep those whose Studies cell names one.
  await page.getByLabel('Rows per page').selectOption('100');
  const trials = await table.locator('tbody tr').evaluateAll((rows: Element[]): string[] =>
    rows.flatMap((row) => {
      const link = row.querySelector('a');
      const studies = row.children[2]?.textContent?.trim() ?? '';
      return link && studies ? [link.href] : [];
    }),
  );

  for (const trial of trials.slice(0, MOST_TRIALS)) {
    await page.goto(trial);
    const variables = page
      .getByRole('navigation', { name: 'Distribution of a variable' })
      .getByRole('link');
    // A trial without observations (or over the view's bound) has no variables to pick.
    await expect(page.locator('main h1')).toBeVisible(SLOW);
    await page.waitForLoadState('networkidle');
    const distributions = await variables.evaluateAll((links: Element[]): string[] =>
      links.map((link) => (link as HTMLAnchorElement).href),
    );
    for (const distribution of distributions.slice(0, MOST_VARIABLES)) {
      await page.goto(distribution);
      await expect(page.locator('main h1')).toBeVisible(SLOW);
      const top = page.getByRole('table', { name: /^Top \d+$/ });
      if ((await top.count()) === 0) continue; // not numerical, or no values
      const accession = top.getByRole('rowheader').getByRole('link').first();
      if ((await accession.count()) === 0) continue; // extremes without a germplasm page
      const name = (await accession.innerText()).trim();
      await accession.click();
      await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible(SLOW);
      return;
    }
  }
  throw new Error('no trial of the server has a numerical variable with values and accessions');
});
