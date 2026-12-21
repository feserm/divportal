import { expect, signInThroughPage, test } from './support/fixtures.ts';
import { profileOf } from './support/profile.ts';

// The profile page: details, the picture, the password, access tokens, sessions and preferences.

test.describe('the password', () => {
  test('is changed with the current one, which ends every session', async ({ page, at }) => {
    const who = await profileOf(page, at, 'nia');
    const next = 'brand new long passphrase 9';
    await page.getByLabel('Current password').fill('not my current password');
    await page.getByLabel('New password').fill(next);
    await page.getByRole('button', { name: 'Change the password' }).click();
    await expect(page.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true');

    await page.getByLabel('Current password').fill(who.password);
    await page.getByLabel('New password').fill(next);
    await page.getByRole('button', { name: 'Change the password' }).click();
    // Signed out, at the sign-in page, with the notice.
    await expect(page.getByRole('status').first()).toContainText('Your password was changed');
    await expect(page.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
    await signInThroughPage(page, at, { username: who.username, password: next });
  });
});

test.describe('the sessions', () => {
  test('[ASVS-7.5.2] are listed, and a second browser ends the first one from the list', async ({
    browser,
    baseURL,
    at,
  }) => {
    const first = await browser.newContext({ baseURL });
    const second = await browser.newContext({ baseURL });
    try {
      const pageOne = await first.newPage();
      const who = await profileOf(pageOne, at, 'pat');
      const pageTwo = await second.newPage();
      await signInThroughPage(pageTwo, at, who);
      await pageTwo.goto(at('/profile'));

      const sessions = pageTwo.getByRole('region', { name: 'Sessions' });
      await expect(sessions.getByRole('row')).toHaveCount(3); // the header and two sessions
      await expect(sessions.getByText('This session')).toHaveCount(1);

      // The other session is the row without the marker.
      await sessions
        .getByRole('row')
        .filter({ hasNotText: 'This session' })
        .getByRole('button', { name: 'End' })
        .click();
      await expect(sessions.getByRole('row')).toHaveCount(2);

      // The first browser is signed out at its next request.
      await pageOne.reload();
      await expect(pageOne.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expect(pageOne.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
      // The second one is still in.
      await pageTwo.reload();
      await expect(pageTwo.getByRole('heading', { name: 'Your profile' })).toBeVisible();
    } finally {
      await first.close();
      await second.close();
    }
  });
});
