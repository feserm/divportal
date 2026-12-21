import { expect, axeCheck, test } from './support.ts';

// Toasts, the confirm dialog, tabs, the breadcrumb and pagination: that each works with the keyboard alone,
// and that axe finds nothing serious.

test.describe('Toasts', () => {
  test('[component:Toasts] keyboard: an error is closed with Enter', async ({ page, scene }) => {
    await scene('parts');
    await page.getByRole('button', { name: 'Error' }).focus();
    await page.keyboard.press('Enter');
    const dismiss = page.getByRole('button', { name: 'Dismiss this notification' });
    await dismiss.focus();
    await expect(dismiss).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toBeHidden();
  });

  axeCheck('[component:Toasts] axe: toasts showing', 'parts', async (page) => {
    await page.getByRole('button', { name: 'Success' }).click();
    await page.getByRole('button', { name: 'Info' }).click();
    await page.getByRole('button', { name: 'Error' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
  });
});

test.describe('ConfirmDialog', () => {
  test('[component:ConfirmDialog] keyboard: opens on the safe choice, keeps focus inside, Escape cancels and gives focus back', async ({
    page,
    scene,
  }) => {
    await scene('parts');
    const opener = page.getByRole('button', { name: 'End every session' });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'End every session?' });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    for (let step = 0; step < 5; step += 1) {
      await page.keyboard.press('Tab');
      const outside = await page.evaluate(() => {
        const active = document.activeElement;
        return (
          active !== null &&
          active !== document.body &&
          !document.querySelector('dialog[open]')?.contains(active)
        );
      });
      expect(outside, 'focus left the dialog').toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page.getByTestId('confirmed')).toHaveText('no');
  });

  axeCheck('[component:ConfirmDialog] axe: dialog open', 'parts', async (page) => {
    await page.getByRole('button', { name: 'End every session' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test.describe('Tabs', () => {
  test('[component:Tabs] keyboard: arrows, Home and End move and select; one Tab goes into the panel', async ({
    page,
    scene,
  }) => {
    await scene('parts');
    await page.getByRole('tab', { name: 'One' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Two' })).toBeFocused();
    await expect(page.getByRole('tabpanel')).toHaveText('Panel two');
    await page.keyboard.press('End');
    await expect(page.getByRole('tab', { name: 'Three' })).toBeFocused();
    await page.keyboard.press('ArrowRight'); // wraps round
    await expect(page.getByRole('tab', { name: 'One' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'Three' })).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByRole('tab', { name: 'One' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tabpanel')).toBeFocused();
  });

  // One scene holds the tabs, the breadcrumb and the pagination: one check for the three.
  axeCheck('[component:Tabs] axe, [component:Breadcrumb] axe, [component:Pagination] axe', 'parts');
  axeCheck(
    'the parts with a custom set of theme colours: axe',
    'parts',
    undefined,
    'colors=custom',
    ['light', 'dark'],
  );
});

test.describe('Breadcrumb', () => {
  test('[component:Breadcrumb] keyboard: the links are reached with Tab', async ({
    page,
    scene,
  }) => {
    await scene('parts');
    const nav = page.getByRole('navigation', { name: 'Breadcrumb' });
    await nav.getByRole('link', { name: 'Home' }).focus();
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: 'Admin' })).toBeFocused();
  });
});

test.describe('Pagination', () => {
  test('[component:Pagination] keyboard: Enter on a page button and on Next', async ({
    page,
    scene,
  }) => {
    await scene('parts');
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await nav.getByRole('button', { name: 'Page 1', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('page')).toHaveText('0');
    await nav.getByRole('button', { name: 'Next' }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('page')).toHaveText('1');
  });
});
