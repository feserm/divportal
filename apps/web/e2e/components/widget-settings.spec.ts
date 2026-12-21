import { expect, inBothThemes, test } from './support.ts';

// WidgetSettings (harness/scenes/widget-settings.svelte): the form every widget of the dashboard shares, drawn from the JSON Schema of its
// configuration. (The upstream project's service and category pickers and its dialog of dashboard defaults served its domain widgets and were
// removed with them, DivPortal ADR-0002.)

test.describe('WidgetSettings', () => {
  test('draws the range, the toggles and the choices, and keeps the keys it does not draw', async ({
    page,
    scene,
  }) => {
    await scene('widget-settings');
    await expect(page.getByLabel('Range').locator('option')).toHaveCount(5);
    await page.getByLabel('Range').selectOption('3m');
    await page.getByLabel('Cumulative').check();
    await page.getByLabel('layout').selectOption('wide');
    await page.getByRole('button', { name: 'Apply' }).click();
    // The list of hidden series is not drawn and comes back as it was.
    expect(JSON.parse((await page.getByTestId('applied').textContent())!)).toEqual({
      range: '3m',
      cumulative: true,
      layout: 'wide',
      hidden: ['0123456789ab'],
    });
    await expect(page.getByTestId('closed')).toHaveText('closed');
  });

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

  test('has its texts in German too', async ({ page, scene }) => {
    await scene('widget-settings', { lang: 'de' });
    await expect(page.getByLabel('Zeitraum')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Übernehmen' })).toBeVisible();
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

  inBothThemes('[component:WidgetSettings] axe: the form', 'widget-settings', async (page) => {
    await expect(page.getByLabel('Range').locator('option')).toHaveCount(5);
  });

  inBothThemes(
    '[component:WidgetSettings] axe: the form with a refused setting',
    'widget-settings',
    async (page) => {
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    },
    'bad',
  );
});
