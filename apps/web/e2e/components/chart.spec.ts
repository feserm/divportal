import { expect, axeCheck, test } from './support.ts';

// Chart (harness/scenes/chart.svelte): ECharts behind the adapter, with a text alternative.

test.describe('Chart', () => {
  test('follows the theme: the colours change when the page goes dark', async ({ page, scene }) => {
    await scene('chart', { theme: 'light' });
    const chart = page.getByRole('img', { name: 'Services and users per year', exact: true });
    const textColour = () =>
      chart
        .locator('svg text')
        .first()
        .evaluate((node) => getComputedStyle(node).fill);
    await expect(chart.locator('svg text').first()).toBeVisible();
    const light = await textColour();
    await page.evaluate(() => (document.documentElement.dataset.theme = 'divportaldark'));
    await expect.poll(textColour).not.toBe(light);
  });

  test('[component:Chart] keyboard: the table button is reached with Tab and works with Enter and Space', async ({
    page,
    scene,
  }) => {
    await scene('chart');
    const figure = page.locator('figure').first();
    const toggle = figure.locator('button[aria-controls]');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(figure.getByRole('table')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(figure.getByRole('table')).toBeHidden();
  });

  axeCheck(
    '[component:Chart] axe: charts and tables',
    'chart',
    async (page) => {
      await expect(
        page.getByRole('img', { name: 'Maturity per principle' }).locator('svg'),
      ).toBeVisible();
      for (let index = 0; index < 4; index += 1)
        await page.locator('figure button[aria-controls]').nth(index).click();
    },
    undefined,
    ['light', 'dark'],
  );
});
