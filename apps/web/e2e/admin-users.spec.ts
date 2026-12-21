import type { Page } from '@playwright/test';
import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';
import {
  activeUser,
  adminApi,
  newPerson,
  permissionsOf,
  registerPending,
  userId,
} from './support/admin.ts';

// M5 sprint 3: the administration of users from the browser. An Admin approves and rejects accounts on the
// page the mail links to, changes roles, revokes a token, ends sessions and deactivates an account; the last
// Admin cannot be removed, and the error is shown. Every test makes its own accounts (unique names), so a
// retry never meets what an earlier try left.

async function signInAsAdmin(page: Page, at: (path: string) => string) {
  await signInThroughPage(page, at, admin);
}
const toast = (page: Page) => page.getByRole('region', { name: 'Notifications' });

test.describe('approving accounts', () => {
  test('an Admin gives the role chosen on the page to the account they approve', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const who = newPerson('rev');
    await registerPending(api, at, who);
    await signInAsAdmin(page, at);
    await page.goto(at('/admin/users/pending'));
    await page.getByLabel('Role given on approval').selectOption('reviewer');
    await page.getByRole('button', { name: `Approve ${who.username}` }).click();
    await expect(toast(page).getByText(`${who.username} was approved.`)).toBeVisible();
    const id = await userId(api, who.username);
    const roles = await api.get<{ result: { key: string }[] }>(`/users/${id}/roles`);
    expect(roles.result.map((role) => role.key)).toEqual(['reviewer']);
    await api.dispose();
  });
});

test.describe('one account', () => {
  test('an Admin gives a role and takes it away, with a confirm for the removal', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const who = newPerson('role');
    const id = await activeUser(api, at, who);
    await signInAsAdmin(page, at);
    await page.goto(at(`/admin/users/${id}`));
    await expect(page.getByRole('heading', { name: who.username, level: 1 })).toBeVisible();
    const roles = page.getByRole('region', { name: 'Roles' });
    await expect(roles.getByRole('listitem').getByText('User', { exact: true })).toBeVisible();

    await roles.getByLabel('Give a role').selectOption('reviewer');
    await roles.getByRole('button', { name: 'Give the role' }).click();
    await expect(
      toast(page).getByText(`${who.username} now holds the role Reviewer.`),
    ).toBeVisible();
    const held = roles.getByRole('listitem');
    await expect(held.getByText('Reviewer', { exact: true })).toBeVisible();

    await roles.getByRole('button', { name: 'Remove the role Reviewer' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove this role?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(held.getByText('Reviewer', { exact: true })).toBeVisible();
    await roles.getByRole('button', { name: 'Remove the role Reviewer' }).click();
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await expect(
      toast(page).getByText(`${who.username} no longer holds the role Reviewer.`),
    ).toBeVisible();
    await expect(held.getByText('Reviewer', { exact: true })).toHaveCount(0);
    await api.dispose();
  });

  test('the last Admin who can sign in cannot be removed, and the error is shown', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    // Only someone who is not an Admin themselves can try: nobody removes their own role. A role that may
    // change roles is made of the Reviewer role for the length of the test, and put back afterwards.
    const before = await permissionsOf(api, 'reviewer');
    const manager = newPerson('mgr');
    const managerId = await registerPending(api, at, manager);
    try {
      const elevated = [
        ...new Set([
          ...before,
          'core.identity.user.read',
          'core.identity.role.read',
          'core.identity.role.assign',
          'core.authz.role.read',
          'core.authz.role.assign',
        ]),
      ];
      expect(
        (await api.send('PUT', '/roles/reviewer/permissions', { permissions: elevated })).status,
      ).toBe(200);
      expect(
        (await api.send('POST', `/users/${managerId}/approve`, { role: 'reviewer' })).status,
      ).toBe(200);
      // The role `user` is what lets a person sign in and read their own account.
      expect((await api.send('POST', `/users/${managerId}/roles`, { role: 'user' })).status).toBe(
        200,
      );
      const adminId = await userId(api, admin.username);

      await signInThroughPage(page, at, manager);
      await page.goto(at(`/admin/users/${adminId}`));
      const roles = page.getByRole('region', { name: 'Roles' });
      await roles.getByRole('button', { name: 'Remove the role Admin' }).click();
      await page
        .getByRole('dialog', { name: 'Remove this role?' })
        .getByRole('button', { name: 'Remove' })
        .click();
      await expect(page.getByRole('alert')).toContainText(
        'The last Admin who can sign in cannot be removed.',
      );
      await expect(roles.getByText('Admin', { exact: true })).toBeVisible();
      const still = await api.get<{ result: { key: string }[] }>(`/users/${adminId}/roles`);
      expect(still.result.map((role) => role.key)).toContain('admin');
    } finally {
      expect(
        (await api.send('PUT', '/roles/reviewer/permissions', { permissions: before })).status,
      ).toBe(200);
      await api.dispose();
    }
  });

  test('an Admin revokes an access token of another person by its id, and the token stops working', async ({
    page,
    playwright,
    baseURL,
    at,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const who = newPerson('tok');
    const id = await activeUser(api, at, who);
    // The person makes a token (through the API, as their own session).
    const theirs = await playwright.request.newContext({ baseURL });
    const login = await theirs.post(at('/api/internal/auth/login'), { data: who });
    const csrf = ((await login.json()) as { csrfToken: string }).csrfToken;
    const made = await theirs.post(at('/api/internal/tokens'), {
      headers: { 'x-csrf-token': csrf },
      data: { name: 'pipeline', scopes: ['core.identity.me.read'] },
    });
    const token = ((await made.json()) as { token: string }).token;
    const works = () =>
      playwright.request.newContext({ baseURL }).then(async (anonymous) => {
        const response = await anonymous.get(at('/api/internal/auth/me'), {
          headers: { authorization: `Bearer ${token}` },
        });
        await anonymous.dispose();
        return response.status();
      });
    expect(await works()).toBe(200);

    await signInAsAdmin(page, at);
    await page.goto(at(`/admin/users/${id}`));
    const tokens = page.getByRole('region', { name: 'Access tokens' });
    await expect(tokens.getByRole('rowheader', { name: 'pipeline' })).toBeVisible();
    // The page never shows the secret, only a prefix.
    await expect(page.locator('body')).not.toContainText(token);
    await tokens.getByRole('button', { name: 'Revoke the token pipeline' }).click();
    await page
      .getByRole('dialog', { name: 'Revoke this token?' })
      .getByRole('button', { name: 'Revoke' })
      .click();
    await expect(toast(page).getByText('The token pipeline was revoked.')).toBeVisible();
    await expect(tokens.getByText('This account has no open access token.')).toBeVisible();
    expect(await works()).toBe(401);
    await theirs.dispose();
    await api.dispose();
  });

  test('an Admin ends all sessions of an account, and deactivates it: the person is signed out and cannot sign in again', async ({
    page,
    playwright,
    baseURL,
    at,
    browser,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const who = newPerson('gone');
    const id = await activeUser(api, at, who);
    const context = await browser.newContext({ baseURL });
    const visitor = await context.newPage();
    await signInThroughPage(visitor, at, who);

    await signInAsAdmin(page, at);
    await page.goto(at(`/admin/users/${id}`));
    // Ending the sessions signs the person out; they can sign in again.
    await page.getByRole('button', { name: 'End all sessions of this account' }).click();
    await page
      .getByRole('dialog', { name: 'End all sessions?' })
      .getByRole('button', { name: 'End all sessions' })
      .click();
    await expect(toast(page).getByText('1 session ended.')).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
    await signInThroughPage(visitor, at, who);

    // Deactivating ends the sessions in the same step and closes the account.
    await page.getByRole('button', { name: 'Deactivate this account' }).click();
    const dialog = page.getByRole('dialog', { name: 'Deactivate this account?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Deactivate this account' }).click();
    await dialog.getByRole('button', { name: 'Deactivate' }).click();
    await expect(toast(page).getByText(`${who.username} was deactivated.`)).toBeVisible();
    await expect(page.getByText('Deactivated', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Deactivate this account' })).toHaveCount(0);
    await visitor.reload();
    await expect(visitor.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
    await visitor.goto(at('/login'));
    await visitor.getByLabel('Username').fill(who.username);
    await visitor.getByLabel('Password', { exact: true }).fill(who.password);
    await visitor.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(visitor.getByRole('alert')).toContainText('The username or password is wrong.');
    await context.close();
    await api.dispose();
  });

  test('an Admin ends every session of everybody, behind a confirm, and stays signed in', async ({
    page,
    playwright,
    baseURL,
    at,
    browser,
  }) => {
    const api = await adminApi(playwright, baseURL, at);
    const who = newPerson('all');
    await activeUser(api, at, who);
    const context = await browser.newContext({ baseURL });
    const visitor = await context.newPage();
    await signInThroughPage(visitor, at, who);

    await signInAsAdmin(page, at);
    await page.goto(at('/admin/users'));
    await page.getByRole('button', { name: 'End every session of everybody' }).click();
    const dialog = page.getByRole('dialog', { name: 'End every session of everybody?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await visitor.reload();
    await expect(visitor.getByRole('button', { name: 'Account menu' })).toBeVisible(); // cancelled: nothing ended
    await page.getByRole('button', { name: 'End every session of everybody' }).click();
    await dialog.getByRole('button', { name: 'End every session' }).click();
    await expect(toast(page).getByText(/sessions? ended\./)).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible(); // the Admin who did it is not locked out
    await context.close();
    await api.dispose();
  });
});
