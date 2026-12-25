import { admin, expect, productName, saveSettings, signIn, test } from './support/fixtures.ts';

test.describe('the shell', () => {
  test('the start page loads and the header shows the instance name from the settings', async ({
    page,
    request,
    at,
  }) => {
    const csrf = await signIn(request, at, admin);
    await saveSettings(request, at, csrf, 'core.settings', (values) => ({
      ...values,
      branding: { ...(values.branding as object), instanceName: 'Test Portal' },
    }));
    await request.post(at('/api/internal/auth/logout'), { headers: { 'x-csrf-token': csrf } });

    await page.goto(at('/'));
    await expect(page.getByRole('banner').getByText('Test Portal')).toBeVisible();
    await expect(page).toHaveTitle('Test Portal');
    // A visitor gets the introduction: "What is <product>?".
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      `What is ${await productName(request, at)}?`,
    );
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
    await page.screenshot({ path: `test-results/shell-${test.info().project.name}.png` });
  });

  test(
    'navigation by link stays under the base path, and assets load from it',
    { tag: '@base-path' },
    async ({ page, at }) => {
      const failed: string[] = [];
      page.on('response', (response) => {
        if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
      });
      await page.goto(at('/'));
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      // The API documentation and About are links of the footer.
      const footer = page.getByRole('navigation', { name: 'About this portal' });
      // The link of the page that is shown is the current one, under any base path.
      await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
      await expect(footer.getByRole('link', { name: 'API documentation' })).not.toHaveAttribute(
        'aria-current',
        'page',
      );
      await footer.getByRole('link', { name: 'API documentation' }).click();
      await expect(page).toHaveURL(new RegExp(`${at('/docs')}$`));
      await expect(
        page.getByRole('heading', { level: 1, name: 'API documentation' }),
      ).toBeVisible();
      // The description of the API (public-api, M8 sprint 1) is one of the v1 routes the page lists; the cell is matched exactly.
      await expect(page.getByRole('cell', { name: '/openapi.json', exact: true })).toBeVisible();
      // The reference is a document of its own (ADR-0038); the page links to it under the base path.
      await expect(page.getByRole('link', { name: 'Open the API reference' })).toHaveAttribute(
        'href',
        at('/docs/reference'),
      );
      await expect(page.getByRole('link', { name: 'Open your profile' })).toHaveAttribute(
        'href',
        at('/profile'),
      );
      await expect(footer.getByRole('link', { name: 'API documentation' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(nav.getByRole('link', { name: 'Home' })).not.toHaveAttribute(
        'aria-current',
        'page',
      );
      // A full load of the same address renders the same page.
      await page.reload();
      await expect(
        page.getByRole('heading', { level: 1, name: 'API documentation' }),
      ).toBeVisible();
      expect(failed).toEqual([]);
    },
  );

  test(
    'an unknown path is the error page with 404 and a way home under the base path',
    { tag: '@base-path' },
    async ({ page, request, at }) => {
      const response = await page.goto(at('/no/such/page'));
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page does not exist.');
      await page.getByRole('link', { name: 'Go home' }).click();
      await expect(page).toHaveURL(new RegExp(`${at('/')}$`));
      // A visitor gets the introduction: "What is <product>?".
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        `What is ${await productName(request, at)}?`,
      );
    },
  );

  test('the theme toggle sets and remembers a theme without a flash', async ({ page, at }) => {
    await page.goto(at('/'));
    const html = page.locator('html');
    await expect(html).not.toHaveAttribute('data-theme', /.+/);
    await page.getByRole('button', { name: 'Dark' }).click();
    await expect(html).toHaveAttribute('data-theme', 'divportaldark');
    await expect(page.getByRole('button', { name: 'Dark' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The stored choice is applied by the inline script before the page paints.
    await page.reload({ waitUntil: 'commit' });
    await expect(html).toHaveAttribute('data-theme', 'divportaldark');
    await page.getByRole('button', { name: 'Light' }).click();
    await expect(html).toHaveAttribute('data-theme', 'divportallight');
    await page.getByRole('button', { name: 'System' }).click();
    await expect(html).not.toHaveAttribute('data-theme', /.+/);
  });
});
