import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { openReference } from './support/reference.ts';

// No serious or critical violation (axe, WCAG 2.1 A and AA) on the pages of the shell and the API
// reference, and the skip link (M5 plan §2, accessibility).
const SERIOUS = ['serious', 'critical'];

async function violations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations
    .filter((violation) => SERIOUS.includes(violation.impact ?? ''))
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
    );
}

// A colour that is still fading in at the moment axe looks is not what a visitor sees: motion is off here.
test.use({ reducedMotion: 'reduce' });

// One theme for the sweeps: both themes are checked where the colours are the point (accessibility-theme-colours.spec.ts).

test.describe('the pages of the shell have no serious accessibility violation', () => {
  for (const scheme of ['light'] as const) {
    test(`signed out, ${scheme} theme`, async ({ page, at }) => {
      await page.emulateMedia({ colorScheme: scheme });
      for (const path of ['/', '/docs', '/no/such/page']) {
        await page.goto(at(path));
        await expect(page.getByRole('banner')).toBeVisible();
        expect(await violations(page), path).toEqual([]);
      }
    });
  }

  // The reference is Scalar's own markup (ADR-0038), in the colours of the shell. No exclusion: it is clean
  // today, and a finding after an upgrade is read before one is named here with its reason and upstream issue.
  for (const scheme of ['light'] as const) {
    test(`the API reference, ${scheme} theme`, async ({ page, at }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openReference(page, at);
      expect(await violations(page)).toEqual([]);
    });
  }
});

test.describe('the keyboard', () => {
  test('a skip link is the first stop and moves focus to the main content', async ({
    page,
    at,
  }) => {
    await page.goto(at('/docs'));
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
  });
});
