import type { Page } from '@playwright/test';
import { expect, navSection } from './fixtures.ts';
import type { JourneyData } from './journey-data.ts';

// Every BrAPI read goes through one budget, 50 calls a minute by default (about 1.2 s a call once the burst of 5 is
// spent). A page that reads on a cold cache (a study: the study, its trial, location and program; then each section)
// can take several seconds, so those waits allow 15 s. On a cold MIRA study page the last of its 7 calls lands after
// 8 to 9 s. The start page's tiles (recent studies, trial results) spend part of the budget too.
export const BRAPI_READ = { timeout: 15_000 };

/**
 * The M5 journey (DivPortal ADR-0009): open a trial's results, pick a trait, find the top 10 accessions, select them,
 * and open one. It runs on the stack `brapi` (MIRA's set) and on `brapi-swap` (the test server's set, fewer calls),
 * with only the names of `journey` changed. The caller has signed in.
 */
export async function trialResultsJourney(
  page: Page,
  at: (path: string) => string,
  journey: JourneyData,
): Promise<void> {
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
}
