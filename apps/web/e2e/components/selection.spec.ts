import type { Page } from '@playwright/test';
import { expect, axeCheck, test } from './support.ts';

// The selection (harness/scenes/selection.svelte, DivPortal ADR-0009, section 7): DataTable's selectable rows and the
// SelectionBar over ui-kit's selection model in `sessionStorage`.

const table = (page: Page) => page.getByRole('table', { name: 'Accessions' });
const bar = (page: Page) => page.getByRole('region', { name: 'Selected germplasm' });

test.describe('the selection', () => {
  test('[component:SelectionBar] keyboard: Space selects a row, the heading selects the page, the bar removes and clears', async ({
    page,
    scene,
  }) => {
    await scene('selection');
    await expect(bar(page)).toBeHidden();
    const first = table(page).getByRole('checkbox', { name: 'Select Accession 0' });
    await first.focus();
    await page.keyboard.press('Space');
    await expect(first).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(table(page).getByRole('checkbox', { name: 'Select Accession 1' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(bar(page).getByText('2 germplasm selected')).toBeVisible();
    // The row without germplasm has no checkbox; the heading selects every row that has one.
    await expect(table(page).getByRole('checkbox')).toHaveCount(10);
    await table(page).getByRole('checkbox', { name: 'Select the rows shown' }).focus();
    await page.keyboard.press('Space');
    await expect(bar(page).getByText('9 germplasm selected')).toBeVisible();

    await bar(page).getByText('Show the selection').focus();
    await page.keyboard.press('Enter');
    const remove = bar(page).getByRole('button', { name: 'Remove Accession 0' });
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(bar(page).getByText('8 germplasm selected')).toBeVisible();
    await expect(first).not.toBeChecked();
    await bar(page).getByRole('button', { name: 'Clear the selection' }).focus();
    await page.keyboard.press('Enter');
    await expect(bar(page)).toBeHidden();
  });

  test('selects all matching, keeps the selection over a reload, and refuses beyond the maximum', async ({
    page,
    scene,
  }) => {
    await scene('selection');
    await page.getByRole('button', { name: 'Select all 23 matching' }).click();
    await expect(bar(page).getByText('22 germplasm selected')).toBeVisible();
    await page.reload();
    await expect(bar(page).getByText('22 germplasm selected')).toBeVisible();
    await bar(page).getByRole('button', { name: 'Clear the selection' }).click();

    await scene('selection', { query: 'max=5' });
    await page.getByRole('button', { name: 'Select all 23 matching' }).click();
    await expect(bar(page).getByText('5 germplasm selected')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '17 not added' })).toBeVisible();
  });

  test('downloads a CSV whose cells a spreadsheet never runs as formulas', async ({
    page,
    scene,
  }) => {
    await scene('selection');
    await table(page).getByRole('checkbox', { name: 'Select the rows shown' }).check();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      bar(page).getByRole('button', { name: 'Download CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('harness-selection.csv');
    const stream = await download.createReadStream();
    let csv = '';
    for await (const chunk of stream) csv += String(chunk);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('PUI,DbId,Name,Selected in');
    expect(lines).toContain(
      `https://doi.org/10.0/acc-2,g2,"'=HYPERLINK(""x"")","Harness, field trial 2024"`,
    );
    expect(lines).toContain(',g1,Accession 1,"Harness, field trial 2024"');
  });

  axeCheck(
    '[component:SelectionBar] axe: the table with selected rows and the open bar',
    'selection',
    async (page) => {
      await table(page).getByRole('checkbox', { name: 'Select Accession 0' }).check();
      await table(page).getByRole('checkbox', { name: 'Select Accession 1' }).check();
      await bar(page).getByText('Show the selection').click();
    },
    undefined,
    ['light', 'dark'],
  );
});
