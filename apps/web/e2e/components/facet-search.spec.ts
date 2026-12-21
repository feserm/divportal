import { expect, axeCheck, test } from './support.ts';
import type { Page } from '@playwright/test';

// FacetSearch (harness/scenes/facet-search.svelte, sprint 3 of M12a): the shared state behind the three looks.
// The scene counts like the catalogue's API. Counting and the chips per look, the keyboard path of the combined
// look, and one axe check per look.

const live = (page: Page) => page.locator('[data-facet-status]');
/**
 * The address as the browser has it. Read from `window.location`, not from the scene's copy (which the scene writes a
 * tick after a change): the harness's `goto` writes the location in the same task as the change, so once an action
 * has been handled the location is current.
 */
const address = async (page: Page) =>
  new URLSearchParams(await page.evaluate(() => window.location.search));
/** The count in a checkbox's name, "BioNet (7)" → 7. */
const countOf = async (page: Page, name: RegExp) => {
  const label = await page
    .getByRole('checkbox', { name })
    .getAttribute('aria-label')
    .catch(() => null);
  const text = label ?? (await page.getByRole('checkbox', { name }).locator('..').innerText());
  return Number(/\((\d+)\)/.exec(text)?.[1]);
};

test.describe('FacetSearch, look sidebar', () => {
  const open = (page: Page, scene: (n: string, o?: object) => Promise<void>, query = '') =>
    scene('facet-search', { query: `look=sidebar${query ? `&${query}` : ''}` });

  test('a filter counts over the other facets, returns to page 0 and is announced', async ({
    page,
    scene,
  }) => {
    await open(page, scene, 'page=2');
    const bionet = await countOf(page, /^BioNet/);
    await page.getByRole('checkbox', { name: /^BioNet/ }).check();
    await expect(live(page)).toHaveText(`${bionet} services match`);
    expect((await address(page)).getAll('f.consortium')).toEqual(['bionet']);
    expect((await address(page)).get('page')).toBeNull();
    // OR within a facet: a second consortium adds services; ticking one never hides its siblings.
    const plantdata = await countOf(page, /^PlantData/);
    await page.getByRole('checkbox', { name: /^PlantData/ }).check();
    // The one service in both consortia is counted once.
    await expect(live(page)).toHaveText(`${bionet + plantdata - 1} services match`);
    await expect(page.getByRole('checkbox', { name: /^No consortium/ })).toBeVisible();
    // AND between facets.
    await page.getByRole('checkbox', { name: /^Production/ }).check();
    const shown = await page.getByTestId('rows').getByRole('listitem').count();
    await expect(live(page)).toHaveText(
      shown === 1 ? '1 service matches' : `${shown} services match`,
    );
  });

  axeCheck(
    '[component:FacetSearch] axe (sidebar): nothing chosen',
    'facet-search',
    undefined,
    'look=sidebar',
  );
});

test.describe('FacetSearch, look bar', () => {
  const open = (scene: (n: string, o?: object) => Promise<void>, query = '', lang?: 'de') =>
    scene('facet-search', { query: `look=bar${query ? `&${query}` : ''}`, lang });
  const facetButton = (page: Page, name: string) =>
    page
      .getByRole('group', { name: 'Filter by' })
      .getByRole('button', { name: new RegExp(`^${name}`) });

  test('a facet button discloses its panel; choosing keeps it open and adds one chip per facet', async ({
    page,
    scene,
  }) => {
    await open(scene, 'page=2');
    const consortium = facetButton(page, 'Consortium');
    await expect(consortium).toHaveAttribute('aria-expanded', 'false');
    await consortium.click();
    await expect(consortium).toHaveAttribute('aria-expanded', 'true');
    const list = page.getByRole('listbox', { name: 'Consortium' });
    await expect(list).toBeFocused();
    const bionet = list.getByRole('option', { name: /^BioNet/ });
    const count = Number(/\((\d+)\)/.exec(await bionet.innerText())?.[1]);
    await bionet.click();
    await expect(bionet).toHaveAttribute('aria-selected', 'true');
    await expect(live(page)).toHaveText(`${count} services match`);
    // The panel stays open while picking: OR within the facet is several clicks.
    await list.getByRole('option', { name: /^PlantData/ }).click();
    await expect(list).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Remove Consortium: BioNet, PlantData' }),
    ).toBeVisible();
    await expect(consortium).toHaveAccessibleName('Consortium 2 chosen');
    const search = await address(page);
    expect(search.getAll('f.consortium')).toEqual(['bionet', 'plantdata']);
    expect(search.get('page')).toBeNull();
    // Escape closes the popover and gives the focus back to its button.
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(consortium).toBeFocused();
    await expect(consortium).toHaveAttribute('aria-expanded', 'false');
  });

  test('a range is applied with Enter, and from > to is refused with a message, not a request', async ({
    page,
    scene,
  }) => {
    await open(scene, 'set=range');
    await facetButton(page, 'Year').click();
    const from = page.getByRole('spinbutton', { name: 'From' });
    await expect(from).toBeFocused();
    await from.fill('2022');
    await page.getByRole('spinbutton', { name: 'To' }).fill('2018');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('“From” must not be greater than “To”.');
    await expect(page.getByTestId('changes')).toHaveText('0');
    await from.fill('2018');
    await page.getByRole('spinbutton', { name: 'To' }).fill('2022');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove Year: 2018–2022' })).toBeVisible();
    const search = await address(page);
    expect([search.get('f.year.min'), search.get('f.year.max')]).toEqual(['2018', '2022']);
    await expect(live(page)).toHaveText(/^\d+ services match$/);
  });

  const openPanel = (name: string) => async (page: Page) => {
    await facetButton(page, name).click();
    await expect(
      page.locator('[role="listbox"], [role="group"][id$="-list"]').last(),
    ).toBeVisible();
  };
  axeCheck(
    '[component:FacetSearch] axe (bar): value panel with a choice',
    'facet-search',
    openPanel('Consortium'),
    'look=bar&f.consortium=bionet',
  );
});

test.describe('FacetSearch, look combined', () => {
  const open = (scene: (n: string, o?: object) => Promise<void>, query = '', lang?: 'de') =>
    scene('facet-search', { query: `look=combined${query ? `&${query}` : ''}`, lang });
  const box = (page: Page) => page.getByRole('combobox', { name: 'Search services' });

  test('[component:FacetSearch] keyboard (combined): the whole path of the spec, step by step', async ({
    page,
    scene,
  }) => {
    await open(scene);
    const combobox = box(page);

    // Tab into the box: the facet list opens, no option is active (a reader says the combobox first).
    await page.keyboard.press('Tab');
    await expect(combobox).toBeFocused();
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
    await expect(combobox).not.toHaveAttribute('aria-activedescendant');
    await expect(page.getByRole('listbox', { name: 'Filter by' })).toMatchAriaSnapshot(`
      - listbox "Filter by":
        - option "Consortium" [selected=false]
        - option "Stage" [selected=false]
    `);

    // ↓ and ↑ move.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    const first = page.getByRole('option', { name: 'Consortium' });
    await expect(combobox).toHaveAttribute(
      'aria-activedescendant',
      (await first.getAttribute('id'))!,
    );
    await expect(first).toHaveAttribute('aria-selected', 'true');

    // Enter opens the facet: its values, the first one active, the focus still in the box.
    await page.keyboard.press('Enter');
    const values = page.getByRole('listbox', { name: 'Consortium' });
    await expect(values).toHaveAttribute('aria-multiselectable', 'true');
    await expect(values.getByRole('option')).toHaveCount(3);
    await expect(combobox).toBeFocused();
    await expect(combobox).toHaveAttribute(
      'aria-activedescendant',
      (await values.getByRole('option').first().getAttribute('id'))!,
    );

    // Typing narrows the values; an arrow, then Space chooses; the list stays open and the count is announced.
    await page.keyboard.type('plant');
    await expect(values.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    const plant = values.getByRole('option', { name: /^PlantData/ });
    await expect(plant).toHaveAttribute('aria-selected', 'true');
    await expect(values).toBeVisible();
    await expect(live(page)).toHaveText(/^\d+ services match$/);
    await expect(page.getByRole('button', { name: 'Remove Consortium: PlantData' })).toBeVisible();
    expect((await address(page)).getAll('f.consortium')).toEqual(['plantdata']);
    await expect(combobox).toBeFocused();

    // Escape goes back one level, the filter text goes; Escape on the facet list closes it, the focus stays.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: 'Filter by' })).toBeVisible();
    await expect(combobox).toHaveValue('');
    const left = page.getByRole('option', { name: 'Consortium, 1 chosen' });
    await expect(left).toBeVisible();
    // The facet just left is the active option: a reader says where the person is.
    await expect(combobox).toHaveAttribute(
      'aria-activedescendant',
      (await left.getAttribute('id'))!,
    );
    await page.keyboard.press('Escape');
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).toBeFocused();

    // Backspace in the empty box removes the last chip, and says so.
    await page.keyboard.press('Backspace');
    await expect(page.getByRole('button', { name: /^Remove Consortium/ })).toHaveCount(0);
    await expect(live(page)).toHaveText('Consortium: PlantData removed. 24 services match');
    await expect(combobox).toBeFocused();

    // Tab leaves for the list; the dropdown is closed.
    await page.keyboard.press('Tab');
    await expect(combobox).not.toBeFocused();
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
  });

  test('facet:value narrows to that facet by id or label, quoted, and is no name search; an unknown facet is text', async ({
    page,
    scene,
  }) => {
    await open(scene, 'set=zero');
    await box(page).click();
    await page.keyboard.type('provider:"IPK Gat');
    const panel = page.getByRole('listbox', { name: 'Provider' });
    await expect(panel.getByRole('option')).toHaveCount(1);
    await expect(panel.getByRole('option', { name: /^IPK Gatersleben/ })).toBeVisible();
    await page.waitForTimeout(400); // past the search's rest
    await expect(page.getByTestId('changes')).toHaveText('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    expect((await address(page)).getAll('f.provider')).toEqual(['ipk']);
    expect((await address(page)).get('q')).toBeNull();

    await box(page).fill('');
    await page.keyboard.press('Escape');
    await box(page).fill('owner:x');
    await expect.poll(async () => (await address(page)).get('q')).toBe('owner:x');
  });

  const prepare =
    (...keys: string[]) =>
    async (page: Page) => {
      await page.keyboard.press('Tab');
      for (const key of keys) {
        if (key.length > 1) await page.keyboard.press(key);
        else await page.keyboard.type(key);
      }
    };
  axeCheck(
    '[component:FacetSearch] axe (combined): a value panel',
    'facet-search',
    prepare('ArrowDown', 'Enter'),
    'look=combined&f.consortium=bionet',
  );
});
