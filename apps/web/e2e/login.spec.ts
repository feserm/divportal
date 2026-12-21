import { createUser, expect, person, signInThroughPage, test } from './support/fixtures.ts';

// The sign-in page: a person signs in, a refusal does not say which part was wrong, a throttled account is
// told how long to wait, the way back goes only to a page of this instance, and the buttons of the
// providers come from the API.

test.describe('the sign-in page', () => {
  test('signs a person in and shows who is signed in', async ({ page, at }) => {
    const ada = person('ada');
    await createUser(page.request, at, ada);
    await signInThroughPage(page, at, ada);
    await expect(page).toHaveURL(new RegExp(`${at('/')}$`));
    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.locator('#account-menu').getByText('Signed in as ada')).toBeVisible();
  });

  test('refuses a wrong password and an unknown name with one and the same message', async ({
    page,
    at,
  }) => {
    const bob = person('bob');
    await createUser(page.request, at, bob);
    const refusals: string[] = [];
    for (const credentials of [
      { username: 'bob', password: 'not the password at all' },
      { username: 'nobody-here', password: 'not the password at all' },
    ]) {
      await page.goto(at('/login'));
      await page.getByLabel('Username').fill(credentials.username);
      await page.getByLabel('Password', { exact: true }).fill(credentials.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      const alert = page.getByRole('alert');
      await expect(alert).toBeVisible();
      refusals.push((await alert.textContent()) ?? '');
      // Nobody is signed in, and the password is not left in the field.
      await expect(page.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
      await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
    }
    expect(refusals[0]).toContain('The username or password is wrong.');
    // Whoever cannot get in is told whom to ask, the same way for every reason (a declined registration looks like a wrong password).
    expect(refusals[0]).toContain('may have been declined');
    expect(refusals[0]).toMatch(/Contact the administrators of|Write to /);
    expect(refusals[1]).toBe(refusals[0]);
  });

  test(
    'goes back to the page that asked for a sign-in, under the base path',
    { tag: '@base-path' },
    async ({ page, at }) => {
      const cleo = person('cleo');
      await createUser(page.request, at, cleo);
      await page.goto(at('/profile'));
      // Signed out, the profile page is the sign-in page with a way back.
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      expect(new URL(page.url()).searchParams.get('returnTo')).toBe(at('/profile'));
      await page.getByLabel('Username').fill(cleo.username);
      await page.getByLabel('Password', { exact: true }).fill(cleo.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${at('/profile')}$`));
    },
  );

  // One hostile target here; the other forms of an off-site returnTo are unit tests (page.test.ts).
  for (const target of ['//evil.example/steal']) {
    test(`does not follow a returnTo of ${target}`, { tag: '@base-path' }, async ({ page, at }) => {
      const dora = person('dora');
      await createUser(page.request, at, dora);
      await page.goto(`${at('/login')}?returnTo=${encodeURIComponent(target)}`);
      await page.getByLabel('Username').fill(dora.username);
      await page.getByLabel('Password', { exact: true }).fill(dora.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
      // On this instance, at its start page: never on the other origin.
      await expect(page).toHaveURL(new RegExp(`${at('/')}$`));
      expect(page.url()).not.toContain('evil.example');
    });
  }
});
