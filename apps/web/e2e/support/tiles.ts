import type { Page } from '@playwright/test';

// No test loads OpenStreetMap's tiles (DivPortal ADR-0007): its servers are run by volunteers, and a test must not
// depend on a third party. Every tile request is answered here with a blank, transparent tile; the request itself is
// still seen, so a test can check what it would have told OSM.

/** A transparent 1×1 PNG. */
const BLANK = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export const TILES = 'https://tile.openstreetmap.org/**';

export async function stubTiles(page: Page): Promise<void> {
  await page.route(TILES, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: BLANK }),
  );
}
