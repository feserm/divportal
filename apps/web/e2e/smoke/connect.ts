import type { Page } from '@playwright/test';
import { expect } from '../support/fixtures.ts';

/**
 * The operator connects the server in `SMOKE_BRAPI_URL` and checks it (a token, if any, was stored by the stack with
 * `set-secret`). Saving the same address again is harmless, so every smoke spec starts with it.
 */
export async function connectSmokeServer(page: Page, at: (path: string) => string): Promise<void> {
  const url = process.env.SMOKE_BRAPI_URL;
  if (!url)
    throw new Error(
      'SMOKE_BRAPI_URL is not set: pnpm test:smoke needs the address of a BrAPI server.',
    );
  await page.goto(at('/admin/brapi'));
  await page.getByLabel('Base URL').fill(url);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The connection was saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(
    page.getByTestId('brapi-calls').locator('tbody tr').first(),
    'the BrAPI server did not answer /serverinfo',
  ).toBeVisible({ timeout: 60_000 });
}
