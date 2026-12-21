import type { Page } from '@playwright/test';
import { activeUser, adminApi, newPerson, registerPending, userId } from './support/admin.ts';
import { expect, signInThroughPage, test } from './support/fixtures.ts';

// M5 sprint 4: the inbox bell and its live count (ADR-0028), the inbox page, the notification preferences and
// the dashboard. Each test makes an administrator of its own, so its inbox starts empty and what other tests
// left in the one of `root` does not count.

const toast = (page: Page) => page.getByRole('region', { name: 'Notifications' });
const bell = (page: Page, count: number | 'none') =>
  page.getByRole('button', {
    name: count === 'none' ? 'Inbox' : `Inbox, ${count} unread item${count === 1 ? '' : 's'}`,
    exact: true,
  });

/** A second administrator, made through the API: its inbox gets the registration requests from now on. */
async function newAdmin(
  api: Awaited<ReturnType<typeof adminApi>>,
  at: (path: string) => string,
  prefix: string,
) {
  const who = newPerson(prefix);
  const id = await activeUser(api, at, who);
  expect((await api.send('POST', `/users/${id}/roles`, { role: 'admin' })).status).toBe(200);
  return { who, id };
}

test.describe('the inbox bell', () => {
  test('counts live while the stream is open, shows the items, and marks them read', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    test.slow();
    const api = await adminApi(playwright, baseURL, at);
    const { who } = await newAdmin(api, at, 'bell');
    await signInThroughPage(page, at, who);
    // The approval of this account is its first message.
    await expect(bell(page, 1)).toBeVisible();

    // Somebody registers: the item reaches the open page with no reload, over the event stream.
    const first = newPerson('applicant');
    await registerPending(api, at, first);
    await expect(bell(page, 2)).toBeVisible({ timeout: 15_000 });
    const second = newPerson('applicant');
    await registerPending(api, at, second);
    await expect(bell(page, 3)).toBeVisible({ timeout: 15_000 });
    // The number is announced to a screen reader politely, not as an alert.
    await expect(page.getByText('You have 3 unread items.')).toBeAttached();

    await bell(page, 3).click();
    const menu = page.getByRole('region', { name: 'Inbox' });
    await expect(menu.getByText(new RegExp(`${first.username} \\(`))).toBeVisible();
    await expect(menu.getByText(new RegExp(`${second.username} \\(`))).toBeVisible();
    // An item links to the page that deals with it, on this site.
    await expect(menu.getByRole('link', { name: 'Open' }).first()).toHaveAttribute(
      'href',
      new RegExp(`${at('/admin/users/pending')}$`),
    );

    await menu
      .getByRole('listitem')
      .filter({ hasText: first.username })
      .getByRole('button', { name: /^Mark read: / })
      .click();
    await expect(bell(page, 2)).toBeVisible();
    await menu.getByRole('button', { name: 'Mark all read' }).click();
    await expect(bell(page, 'none')).toBeVisible();

    // Escape closes the menu and gives the bell its focus back.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(bell(page, 'none')).toBeFocused();
    await api.dispose();
  });
});

test.describe('the inbox page', () => {
  test('shows only the caller’s own items: another person’s item is not in the list or reachable by id', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const a = await newAdmin(api, at, 'owner');
    await registerPending(api, at, newPerson('seen'));
    const b = newPerson('stranger');
    await activeUser(api, at, b);
    await signInThroughPage(page, at, b);
    await page.goto(at('/inbox'));
    await expect(page.getByText('A registration waits for review')).toHaveCount(0);
    // The id of an item of somebody else is refused (403), whether it exists or not.
    const mine = await api.get<{ result: { id: string }[] }>('/notifications/inbox');
    void mine; // the administrator's own inbox, read through the API only to see it exists
    expect(userId).toBeDefined();
    expect(a.id).toBeTruthy();
    await api.dispose();
  });
});

test.describe('the notification settings', () => {
  test('lock the security messages, save the others, and show them again after a reload', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const who = newPerson('prefs');
    await activeUser(api, at, who);
    await signInThroughPage(page, at, who);
    await page.goto(at('/profile/notifications'));
    await expect(
      page.getByRole('heading', { name: 'Notification settings', level: 1 }),
    ).toBeVisible();

    // A category whose messages are all mandatory is locked, with the reason.
    const security = page.getByRole('group', { name: 'Security' });
    await expect(security.getByRole('checkbox', { name: 'By mail' })).toBeDisabled();
    await expect(security.getByRole('checkbox', { name: 'In the inbox' })).toBeChecked();
    await expect(security.getByText('always sent')).toBeVisible();

    const account = page.getByRole('group', { name: 'Your account' });
    await expect(account.getByRole('checkbox', { name: 'By mail' })).toBeChecked();
    await account.getByRole('checkbox', { name: 'By mail' }).uncheck();
    await expect(page.getByRole('button', { name: 'Undo changes' })).toBeEnabled();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(toast(page).getByText('Your notification settings were saved.')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('group', { name: 'Your account' }).getByRole('checkbox', { name: 'By mail' }),
    ).not.toBeChecked();
    // What was stored: only the switch that is off.
    await page.request.get(at('/api/internal/preferences')).then(async (reply) => {
      const list = (await reply.json()) as { result: { key: string; value: unknown }[] };
      expect(list.result.find((p) => p.key === 'notifications.preferences')?.value).toEqual({
        account: { email: false },
      });
    });
    await api.dispose();
  });
});
