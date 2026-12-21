import { violations } from './support/a11y.ts';
import { adminApi, newPerson, registerPending } from './support/admin.ts';
import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';

// M5 sprint 4: no serious or critical axe violation on the dashboard (with its cards), the bell with its menu
// open, the inbox page and the notification settings.

test.use({ reducedMotion: 'reduce' });

// One theme for the sweeps: both themes are checked where the colours are the point (accessibility-theme-colours.spec.ts).

for (const scheme of ['light'] as const) {
  test.describe(`the inbox and the dashboard, ${scheme} theme`, () => {
    test('have no serious violation', async ({ page, playwright, baseURL, at }) => {
      test.slow();
      const api = await adminApi(playwright, baseURL, at);
      await registerPending(api, at, newPerson(`axe${scheme}`));
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await signInThroughPage(page, at, admin);
      const clean = async (what: string) => expect(await violations(page), what).toEqual([]);

      await page.goto(at('/'));
      await expect(
        page.getByRole('region', { name: 'Registrations waiting for approval' }),
      ).toContainText(/wait/);
      await expect(
        page.getByRole('region', { name: 'Mail that could not be delivered' }),
      ).toBeVisible();
      await clean('the dashboard');

      await page.getByRole('button', { name: /^Inbox/ }).click();
      await expect(page.getByRole('region', { name: 'Inbox' })).toBeVisible();
      await clean('the bell with its menu open');
      await page.keyboard.press('Escape');

      await page.goto(at('/inbox'));
      await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
      await clean('/inbox');

      await page.goto(at('/profile/notifications'));
      await expect(
        page.getByRole('heading', { name: 'Notification settings', level: 1 }),
      ).toBeVisible();
      await clean('/profile/notifications');
      await page
        .getByRole('group', { name: 'Your account' })
        .getByRole('checkbox')
        .first()
        .uncheck();
      await clean('/profile/notifications with a change');
      await api.dispose();
    });
  });
}
