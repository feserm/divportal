import { expect, test } from './support/fixtures.ts';

// The default header and the footer, for a visitor who is not signed in, under both base paths.
test.describe('the default header and the footer', () => {
  test('show no logo until an operator uploads one, and ask for no icon file', async ({
    page,
    at,
  }) => {
    const bad: string[] = [];
    page.on('response', (response) => {
      if (response.status() >= 400) bad.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(at('/'));
    await expect(page.locator('header img')).toHaveCount(0);
    await expect(page.locator('header a').first()).toContainText(/\S/);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', 'data:,');
    expect(bad).toEqual([]);
  });

  test('show the copyright of the instance and the fixed attribution of the software, with a licence link', async ({
    page,
    at,
  }) => {
    await page.goto(at('/'));
    const footer = page.getByRole('contentinfo');
    await expect(footer).toContainText(`© ${new Date().getFullYear()} `);
    const attribution = footer.getByTestId('software-attribution');
    await expect(attribution).toContainText('Powered by DivPortal');
    await expect(attribution).toContainText(/\d+\.\d+\.\d+/);
    await expect(attribution.getByRole('link', { name: 'ISC licence' })).toHaveAttribute(
      'href',
      'https://spdx.org/licenses/ISC.html',
    );
  });
});
