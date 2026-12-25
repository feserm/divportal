import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';
import { journeyData } from './support/journey-data.ts';
import { trialResultsJourney } from './support/journeys.ts';

// The swappability check of M5 (DivPortal ADR-0009, section 11; docs/implementation.md, section 6): the M5 journey
// against a second server's data, the set recorded from the BrAPI Community Test Server, with fewer calls. The stack
// `brapi-swap` starts connected, and its brapi-mock has every `POST search/*` and every single-item call switched off,
// so brapi.client's `GET` fallbacks and `readOne`'s filtered lists are what run.

const FIXTURES = 'brapi-test-server-2026-12';

test('open a trial, pick a trait, find the top 10 accessions, open one, on another server with fewer calls', async ({
  page,
  at,
}) => {
  test.setTimeout(120_000);
  await signInThroughPage(page, at, admin);
  // brapi.client learns the server's calls, as the operator's "Check again" does; no search is among them.
  await page.goto(at('/admin/modules'));
  await page.getByTestId('brapi-status-card').getByRole('link', { name: 'BrAPI server' }).click();
  await page.getByRole('button', { name: 'Check again' }).click();
  const calls = page.getByTestId('brapi-calls');
  await expect(calls.locator('tbody tr').first()).toBeVisible();
  await expect(calls).not.toContainText('search/');

  await trialResultsJourney(page, at, journeyData(FIXTURES));
});
