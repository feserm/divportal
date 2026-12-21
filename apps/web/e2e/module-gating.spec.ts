import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';

// M1 (DivPortal ADR-0003): the operator's page of modules. The stack `gating` runs the full profile plus two
// fixture modules and a static capability source that offers `GET studies` and `GET seasons`:
// `test.gating` (requires `GET studies`) is on, and `test.unmet` (requires `GET observationunits`) is
// unavailable. The test puts back what it switches.

test('the operator sees an unavailable module with its missing call, and switches an optional module off and on', async ({
  page,
  at,
}) => {
  await signInThroughPage(page, at, admin);
  const menuEntry = page.locator(`a[href="${at('/test/gating')}"]`);
  await expect(menuEntry.first()).toBeAttached();

  await page.goto(at('/admin/modules'));
  await expect(page.getByRole('heading', { name: 'Modules', level: 1 })).toBeVisible();

  const unmet = page.getByTestId('module-test.unmet');
  await expect(unmet.getByTestId('state')).toHaveText('Unavailable');
  await expect(unmet).toContainText('The server does not offer GET observationunits');
  await expect(page.getByTestId('module-core.settings')).toContainText(
    'A core module is always on.',
  );

  const gating = page.getByTestId('module-test.gating');
  const toggle = page.getByRole('checkbox', { name: 'Switch Gating fixture on or off' });
  await expect(gating.getByTestId('state')).toHaveText('On');
  // The widget that needs GET seasons is shown, so nothing is listed as hidden.
  await expect(gating).not.toContainText('Hidden widgets');

  await toggle.uncheck();
  await expect(gating.getByTestId('state')).toHaveText('Off');
  await expect(menuEntry).toHaveCount(0);

  await toggle.check();
  await expect(gating.getByTestId('state')).toHaveText('On');
  await expect(menuEntry.first()).toBeAttached();
});
