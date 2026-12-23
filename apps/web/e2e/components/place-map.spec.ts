import { expect, axeCheck, test } from './support.ts';

// PlaceMap (harness/scenes/place-map.svelte): places on OpenStreetMap with Leaflet (DivPortal ADR-0007), with a table
// as its text alternative. The tiles are stubbed (support/tiles.ts); the requests are still seen.

test.describe('PlaceMap', () => {
  test('asks OSM for tiles with the origin as Referer, never the page', async ({ page, scene }) => {
    const tile = page.waitForRequest(/^https:\/\/tile\.openstreetmap\.org\//);
    await scene('place-map');
    const headers = await (await tile).allHeaders();
    const origin = new URL(page.url()).origin;
    expect(headers.referer).toBe(`${origin}/`);
    await expect(page.getByText('OpenStreetMap', { exact: true }).first()).toBeVisible();
  });

  test('draws the places it can, and keeps a name from the server as text', async ({
    page,
    scene,
  }) => {
    await scene('place-map');
    const map = page.getByRole('region', { name: 'Field sites' }).first();
    await expect(map.locator('path.leaflet-interactive')).toHaveCount(2);
    await map.locator('path.leaflet-interactive').nth(1).hover();
    await expect(page.locator('.leaflet-tooltip')).toHaveText(
      '<img src=x onerror="window.__hacked=1">Field',
    );
    expect(await page.evaluate(() => (window as unknown as { __hacked?: number }).__hacked)).toBe(
      undefined,
    );
  });

  test('[component:PlaceMap] keyboard: the table lists the places, and a place is chosen with Enter', async ({
    page,
    scene,
  }) => {
    await scene('place-map');
    const figure = page.locator('figure').first();
    const toggle = figure.locator('button[aria-controls]');
    await toggle.focus();
    await page.keyboard.press('Enter');
    const table = figure.getByRole('table');
    await expect(table.locator('tbody tr')).toHaveCount(2);
    await table.getByRole('button', { name: 'Gatersleben' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('chosen')).toHaveText('Gatersleben');
  });

  axeCheck(
    '[component:PlaceMap] axe: maps and tables',
    'place-map',
    async (page) => {
      await expect(page.locator('.leaflet-container').first()).toBeVisible();
      for (let index = 0; index < 2; index += 1)
        await page.locator('figure button[aria-controls]').nth(index).click();
    },
    undefined,
    ['light', 'dark'],
  );
});
