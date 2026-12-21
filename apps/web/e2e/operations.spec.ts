import type { Page } from '@playwright/test';
import { makeDelivery } from '@divportal/testing';
import { adminApi, unique, userId } from './support/admin.ts';
import { withDb } from './support/db.ts';
import { admin, expect, signInThroughPage, test } from './support/fixtures.ts';

// M5 sprint 4, the operations screens from the browser: an Admin changes a setting and finds the entry in
// the logs with the right actor; pages the logs and downloads them; looks at the system page and the
// notification status, and repairs a dead delivery from each. Every test makes rows with a name of its own
// (a random tag), so a retry and the tests of the other project never meet each other's.

const toast = (page: Page) => page.getByRole('region', { name: 'Notifications' });
const signInAsAdmin = (page: Page, at: (path: string) => string) =>
  signInThroughPage(page, at, admin);

test.describe('an Admin changes a setting', () => {
  test('the logs show the change with the right actor, and the form stored only what differs from the defaults', async ({
    page,
    playwright,
    baseURL,
    at,
    basePath,
  }) => {
    test.slow();
    const api = await adminApi(playwright, baseURL, at);
    const adminId = await userId(api, admin.username);
    const before = await api.get<{ version: number; values: Record<string, unknown> }>(
      '/settings/core.audit',
    );
    try {
      // Start from "all defaults", as an instance that was never saved.
      expect(
        (await api.send('PUT', '/settings/core.audit', { version: before.version, values: {} }))
          .status,
      ).toBe(200);
      await signInAsAdmin(page, at);
      await page.goto(at('/admin/settings/core.audit'));
      await expect(page.getByLabel('Keep audit entries for (days)')).toBeVisible();
      const days = page.getByLabel('Keep audit entries for (days)');
      await days.fill('401');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(toast(page).getByText('The settings were saved.')).toBeVisible();

      // Only the value that differs was stored: a later change of a default still reaches this instance.
      const stored = await withDb(
        basePath,
        async (client) =>
          (
            await client.query<{ value: Record<string, unknown> }>(
              `select value from settings_setting where module_id = 'core.audit'`,
            )
          ).rows[0]!.value,
      );
      expect(stored).toEqual({ retentionDays: 401 });

      // The request is in the logs, as this Admin, with the body as it was sent.
      await page.goto(
        at('/admin/logs?endpoint=%2Fapi%2Finternal%2Fsettings&method=PUT&outcome=ok&source=api'),
      );
      await expect(page.getByRole('heading', { name: 'Logs', level: 1 })).toBeVisible();
      const table = page.getByRole('table', { name: 'Logs' });
      const newest = table.getByRole('row').nth(1);
      await expect(newest.getByRole('link', { name: admin.username })).toHaveAttribute(
        'href',
        new RegExp(`/admin/users/${adminId}$`),
      );
      await expect(newest).toContainText('PUT /api/internal/settings/{module}');
      await newest.getByRole('link').first().click();
      await expect(page.getByRole('heading', { name: 'Log entry', level: 1 })).toBeVisible();
      await expect(page.getByText(adminId)).toBeVisible();
      await expect(page.getByText('"retentionDays": 401')).toBeVisible();
      await expect(page.getByText('Secrets were replaced by [redacted]')).toBeVisible();

      // The event of the change reaches the trail a moment later, with the same actor.
      await expect
        .poll(
          async () => {
            await page.goto(
              at(`/admin/logs?action=${encodeURIComponent('settings.changed@1')}&user=${adminId}`),
            );
            return page.getByRole('table', { name: 'Logs' }).getByRole('row').count();
          },
          { timeout: 60_000 },
        )
        .toBeGreaterThan(1);
    } finally {
      const now = await api.get<{ version: number }>('/settings/core.audit');
      await api.send('PUT', '/settings/core.audit', {
        version: now.version,
        values: before.values,
      });
      await api.dispose();
    }
  });
});

test.describe('the notification status', () => {
  test('lists deliveries without their content, requeues a dead one, and sends a test mail to the Admin', async ({
    page,
    at,
    basePath,
  }) => {
    test.slow();
    const template = `e2e.dead.${unique('n')}`;
    const delivery = await withDb(basePath, (client) =>
      makeDelivery(client, {
        template,
        status: 'dead',
        attempts: 8,
        lastError: 'smtp-timeout',
        subject: 'A subject that must not be shown',
        textBody: 'A body that must not be shown',
        recipientAddress: 'nobody-shows-this@example.org',
      }),
    );
    try {
      await signInAsAdmin(page, at);
      await page.goto(
        at(`/admin/notifications?status=dead&template=${encodeURIComponent(template)}`),
      );
      await expect(
        page.getByRole('heading', { name: 'Notification status', level: 1 }),
      ).toBeVisible();
      const table = page.getByRole('table', { name: 'Delivery list' });
      const row = table.getByRole('row').filter({ hasText: template });
      await expect(row).toContainText('Dead');
      await expect(row).toContainText('smtp-timeout');
      // Metadata only: nothing of the content or the address reaches the page.
      const html = await page.content();
      for (const secret of [
        'A subject that must not be shown',
        'A body that must not be shown',
        'nobody-shows-this@example.org',
      ]) {
        expect(html).not.toContain(secret);
      }

      await row.getByRole('button', { name: `Requeue the delivery of ${template}` }).click();
      const dialog = page.getByRole('dialog', { name: 'Requeue this delivery?' });
      await dialog.getByRole('button', { name: 'Requeue' }).click();
      await expect(toast(page).getByText('The delivery is queued again.')).toBeVisible();
      await expect(table.getByRole('row').filter({ hasText: template })).toHaveCount(0);
      const after = await withDb(
        basePath,
        async (client) =>
          (
            await client.query<{ status: string }>(
              `select status from notify_delivery where id = $1`,
              [delivery.id],
            )
          ).rows[0]!.status,
      );
      expect(after).not.toBe('dead');

      // The test mail goes to the Admin's own address.
      await page.getByRole('button', { name: 'Send a test mail' }).click();
      await expect(
        toast(page).getByText('The test mail is queued for your address.'),
      ).toBeVisible();
    } finally {
      await withDb(basePath, (client) =>
        client.query(`delete from notify_delivery where id = $1`, [delivery.id]),
      ).catch(() => undefined);
    }
  });
});
