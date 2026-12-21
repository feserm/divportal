import type { Locator, Page } from '@playwright/test';
import { expect, axeCheck, test } from './support.ts';

// DashboardGrid (harness/scenes/dashboard-grid.svelte): the widget grid on Snapgrid, behind the adapter of
// `packages/ui-kit/src/dashboard-grid`: moving and resizing by button and by pointer, the keyboard order, and axe.

const tile = (page: Page, id: string) => page.locator(`[data-grid-id="${id}"]`);
const layout = async (page: Page) =>
  JSON.parse((await page.getByTestId('layout').textContent()) ?? '[]') as [
    string,
    number,
    number,
    number,
    number,
  ][];
const at = async (page: Page, id: string) =>
  (await layout(page)).find(([name]) => name === id)!.slice(1);
const status = (page: Page) => page.locator('[role="status"]').filter({ hasText: /./ });

test.describe('DashboardGrid', () => {
  test('moves a tile with the buttons, announces the new place, and keeps focus on the button', async ({
    page,
    scene,
  }) => {
    await scene('dashboard-grid', { query: 'edit' });
    const before = await at(page, 'cards');
    expect(before).toEqual([6, 0, 6, 3]);
    const left = page.getByRole('button', { name: 'Move Service cards down' });
    await left.click();
    await expect(left).toBeFocused();
    // Down: the tile below it is the tuned card? No: nothing is below it at x 6..12, so it cannot move.
    await expect(status(page).first()).toHaveText(/Service cards cannot move further/);
    // A tile in the way is passed when there is room beyond it, and refused when there is none.
    const blocked = page.getByRole('button', { name: 'Move Trends right' });
    await blocked.click();
    await expect(status(page).first()).toContainText('Trends cannot move further');
    const right = page.getByRole('button', { name: 'Move Tuned card right' });
    await right.click();
    await expect(right).toBeFocused();
    await expect.poll(() => at(page, 'tuned')).toEqual([5, 4, 4, 3]);
    await expect(status(page).first()).toContainText('Tuned card moved to row 5, column 6.');
    await expect(page.getByTestId('changes')).toContainText('move:tuned');
  });

  test('moves and resizes by pointer, from the grip and from the resize handle', async ({
    page,
    scene,
  }) => {
    await scene('dashboard-grid', { query: 'edit' });
    // Near the edge of the window dnd-kit scrolls the page by an amount that depends on how many frames the drag takes
    // (the harness page is taller than the window), and the next measurement is then of a page that has moved. Each
    // drag starts with its handle in the middle of the window and stays well inside it.
    const centre = (locator: Locator) =>
      locator.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }));
    await centre(tile(page, 'tuned').locator('.dashboard-resize'));
    const handle = await tile(page, 'tuned').locator('.dashboard-resize').boundingBox();
    const size = await at(page, 'tuned');
    await page.mouse.move(handle!.x + 12, handle!.y + 12);
    await page.mouse.down();
    await page.mouse.move(handle!.x + 60, handle!.y + 40, { steps: 4 });
    await page.mouse.move(handle!.x + 160, handle!.y + 90, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => at(page, 'tuned')).not.toEqual(size);
    await expect(page.getByTestId('changes')).toContainText('resize:tuned');

    const gripOf = page.getByRole('button', { name: 'Move Quiet card', exact: true });
    await centre(gripOf);
    const grip = await gripOf.boundingBox();
    const before = await at(page, 'quiet');
    await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip!.x + grip!.width / 2 + 40, grip!.y + 40, { steps: 4 });
    await page.mouse.move(grip!.x + grip!.width / 2 + 200, grip!.y + 120, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => at(page, 'quiet')).not.toEqual(before);
    await expect(page.getByTestId('changes')).toContainText('move:quiet');
  });

  test('[component:DashboardGrid] keyboard: every control is reached with Tab, in reading order, and the resize handle is not a stop', async ({
    page,
    scene,
  }) => {
    await scene('dashboard-grid', { query: 'edit' });
    await page.getByRole('button', { name: 'Move Trends', exact: true }).focus();
    const stops: string[] = [];
    for (let step = 0; step < 13; step += 1) {
      stops.push(
        await page.evaluate(
          () =>
            document.activeElement?.getAttribute('aria-label') ??
            (document.activeElement as HTMLElement | null)?.innerText ??
            '',
        ),
      );
      await page.keyboard.press('Tab');
    }
    expect(stops.slice(0, 12)).toEqual([
      'Move Trends',
      'Move Trends left',
      'Move Trends right',
      'Move Trends up',
      'Move Trends down',
      'Make Trends wider',
      'Make Trends narrower',
      'Make Trends taller',
      'Make Trends shorter',
      'Remove Trends',
      // The chart itself (read with the arrow keys) and its own button come before the next tile's controls.
      'Services per year',
      'Show the data as a table',
    ]);
    // A button works with Enter and with Space.
    await page.getByRole('button', { name: 'Make Trends narrower' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect.poll(() => at(page, 'trends')).toEqual([0, 0, 4, 4]);
  });

  axeCheck(
    '[component:DashboardGrid] axe: has no serious violation in edit mode',
    'dashboard-grid',
    async () => {},
    'edit',
  );
});
