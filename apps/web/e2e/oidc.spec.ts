import { linkIn, mailTo } from './support/db.ts';
import { approve, providerButton, useStubProvider } from './support/oidc.ts';
import { createUser, expect, person, test } from './support/fixtures.ts';

// Sign-in at a provider, with a provider that runs on a local port (no third party is called): a new
// account waits for approval, an address that an account holds is not signed in but mailed, the mailed
// link connects the provider, and an account without a password confirms its identity at the provider.

const { idp, signInAs } = useStubProvider();

test.describe('a sign-in at a provider', () => {
  test(
    'signs in an administrator, who reaches the administration with no password (M0 acceptance)',
    { tag: '@base-path' },
    async ({ page, playwright, baseURL, at }) => {
      signInAs({
        subject: 'sub-oidc-admin',
        email: 'oidc-admin@example.org',
        emailVerified: true,
        preferredUsername: 'oidcadmin',
      });
      // The first sign-in makes an account that waits; an Admin approves it with the role `admin`.
      await page.goto(at('/login'));
      await providerButton(page).click();
      await expect(page).toHaveURL(/\/login\?error=account-pending$/);
      await approve(playwright, baseURL, at, 'oidcadmin', 'admin');

      await page.goto(at('/login'));
      await providerButton(page).click();
      await expect(page).toHaveURL(new RegExp(`${at('/')}$`));
      await page.getByRole('button', { name: 'Account menu' }).click();
      await expect(page.locator('#account-menu').getByText('Signed in as oidcadmin')).toBeVisible();
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      await expect(nav.getByText('Administration')).toBeVisible();
      await page.goto(at('/admin/users'));
      await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    },
  );

  test('[ASVS-10.2.1] says why a sign-in failed on the sign-in page, with a fixed code and none of the provider’s words', async ({
    page,
    at,
  }) => {
    signInAs({
      subject: 'sub-broken',
      email: 'broken@example.org',
      emailVerified: true,
      preferredUsername: 'broken',
    });
    await page.goto(at('/login'));
    idp.fail.token = true;
    try {
      await providerButton(page).click();
      await expect(page).toHaveURL(/\/login\?error=provider-unavailable$/);
      await expect(page.getByRole('alert')).toContainText(
        'The sign-in provider could not be reached or answered unexpectedly.',
      );
    } finally {
      idp.fail.token = false;
    }
    // A made-up code in the address shows nothing: the page takes only the codes it knows.
    await page.goto(`${at('/login')}?error=Secret+provider+text`);
    await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
    await expect(page.getByText('Secret provider text')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('does not sign in an address that an account holds: a mail goes to its holder, who connects the provider', async ({
    page,
    at,
    basePath,
    context,
  }) => {
    const wren = person('wren');
    await createUser(page.request, at, wren);
    signInAs({
      subject: 'sub-wren',
      email: 'wren@example.org',
      emailVerified: true,
      preferredUsername: 'wren',
    });

    await page.goto(at('/login'));
    await providerButton(page).click();
    await expect(page).toHaveURL(new RegExp(`${at('/login')}\\?notice=check-mail$`));
    await expect(page.getByRole('status').first()).toContainText(
      'If an account already uses the address your provider gave us',
    );
    expect((await context.cookies()).some((c) => c.name === '__Host-session')).toBe(false);

    // The holder opens the link from the mail: not signed in, so they sign in first and come back.
    const link = linkIn(await mailTo(basePath, 'wren@example.org', 'identity.oidc-link'));
    expect(link.path).toBe(at('/link-sign-in'));
    await page.goto('about:blank');
    await page.goto(`${at('/link-sign-in')}#token=${encodeURIComponent(link.token)}`);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    // The token is in neither address on the way.
    expect(page.url()).not.toContain(link.token);
    await page.getByLabel('Username').fill(wren.username);
    await page.getByLabel('Password', { exact: true }).fill(wren.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Connect a sign-in provider' })).toBeVisible();
    expect(page.url()).not.toContain(link.token);
    await expect(page).toHaveURL(new RegExp(`${at('/link-sign-in')}$`));

    // The page cannot name the provider before it is confirmed, and says what confirming does.
    await page.getByRole('button', { name: 'Connect the provider' }).click();
    await expect(page.getByRole('status')).toContainText(
      'Stub provider is connected to your account.',
    );

    // The link was single use.
    await page.goto('about:blank');
    await page.goto(`${at('/link-sign-in')}#token=${encodeURIComponent(link.token)}`);
    await page.getByRole('button', { name: 'Connect the provider' }).click();
    await expect(page.getByRole('alert')).toContainText('not valid');

    // From now on the provider signs wren in.
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('button', { name: 'Log out' }).click();
    // Signed out only once the page says so: a sign-in page asked for earlier still sees the session.
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
    await page.goto(at('/login'));
    await providerButton(page).click();
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.locator('#account-menu').getByText('Signed in as wren')).toBeVisible();
  });
});
