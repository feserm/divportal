import { expect, axeCheck, test } from './support.ts';

// WidgetSettings (harness/scenes/widget-settings.svelte): the form every widget of the dashboard shares, drawn from the JSON Schema of its
// configuration. (The upstream project's service and category pickers and its dialog of dashboard defaults served its domain widgets and were
// removed with them, DivPortal ADR-0002.)

test.describe('WidgetSettings', () => {
  test('refuses what breaks the widget’s schema, says so, and applies nothing; Cancel changes nothing', async ({
    page,
    scene,
  }) => {
    await scene('widget-settings', { query: 'bad' });
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('alert')).toContainText('Some settings are not valid');
    await expect(page.getByTestId('applied')).toHaveText('');
    await expect(page.getByTestId('closed')).toHaveText('open');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('applied')).toHaveText('');
    await expect(page.getByTestId('closed')).toHaveText('closed');
  });

  test('[component:WidgetSettings] keyboard: every control is reached with Tab in reading order, and Enter applies it', async ({
    page,
    scene,
  }) => {
    await scene('widget-settings');
    const names = async () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return (
          el?.getAttribute('aria-label') ??
          (el?.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent?.trim() : null) ??
          el?.closest('label')?.textContent?.trim() ??
          el?.textContent?.trim() ??
          ''
        );
      });
    await page.getByLabel('Range').focus();
    const seen: string[] = [await names()];
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press('Tab');
      seen.push(await names());
    }
    expect(seen).toEqual(['Range', 'Cumulative', 'layout', 'Cancel', 'Apply']);
    // Apply with Enter on the button: the configuration it was opened with comes back, whole.
    await page.getByRole('button', { name: 'Apply' }).focus();
    await page.keyboard.press('Enter');
    expect(JSON.parse((await page.getByTestId('applied').textContent())!)).toEqual({
      range: '1y',
      cumulative: false,
      layout: 'compact',
      hidden: ['0123456789ab'],
    });
  });

  axeCheck(
    '[component:WidgetSettings] axe: the form with a refused setting',
    'widget-settings',
    async (page) => {
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    },
    'bad',
  );
});
