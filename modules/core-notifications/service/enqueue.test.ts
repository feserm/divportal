import { Forbidden, Invalid, Unauthorized } from '@divportal/contracts';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { mail, useNotifications } from '../test/harness.ts';
import { NotificationError } from './notifications.ts';

const harness = useNotifications();

describe('enqueue', () => {
  it('stores a queued row when the caller commits, and returns its id', async () => {
    const t = await harness.start();
    const id = await t.mail.send(
      mail({
        recipientAddress: 'ada@example.org',
        subject: 'Hello',
        text: 'Hi Ada',
        html: '<p>Hi</p>',
      }),
    );
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const row = await t.delivery(id!);
    expect(row).toMatchObject({
      template: 'test.message',
      channel: 'email',
      recipient_address: 'ada@example.org',
      recipient_user_id: null,
      locale: 'en', // the setting defaultLocale
      subject: 'Hello',
      text_body: 'Hi Ada',
      html_body: '<p>Hi</p>',
      sensitive: false,
      status: 'queued',
      attempts: 0,
      locked_until: null,
      last_error: null,
      sent_at: null,
      transport: null,
    });
    expect(row.next_attempt_at.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('rolls back every message of a transaction together (multi-row write)', async () => {
    const t = await harness.start();
    await expect(t.mail.sendAll([mail(), mail(), mail()], { failAfter: true })).rejects.toThrow(
      /failed after/,
    );
    expect(await t.deliveries()).toEqual([]);
    const ids = await t.mail.sendAll([mail(), mail(), mail()]);
    expect(ids).toHaveLength(3);
    expect(await t.deliveries()).toHaveLength(3);
  });

  it('throws outside ctx.db.tx(), also with a transaction that is not the kernel’s', async () => {
    const t = await harness.start();
    await expect(t.mail.outsideTx(mail())).rejects.toBeInstanceOf(NotificationError);
    await expect(t.mail.outsideTx(mail())).rejects.toThrow(/inside ctx\.db\.tx\(\)/);
    expect(await t.deliveries()).toEqual([]);
  });

  describe('wake-up (pg_notify)', () => {
    async function listener(url: string) {
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      await client.query('listen notify_delivery');
      const heard: string[] = [];
      client.on('notification', (message) => heard.push(message.payload ?? ''));
      return { heard, end: () => client.end() };
    }
    const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

    it('notifies on commit with the id only, and not on rollback', async () => {
      const t = await harness.start();
      const { heard, end } = await listener(t.databaseUrl);
      try {
        await t.mail.send(mail(), { failAfter: true }).catch(() => undefined);
        await settle();
        expect(heard).toEqual([]);
        const id = await t.mail.send(mail({ recipientAddress: 'secret-person@example.org' }));
        await settle();
        expect(heard).toEqual([id]);
      } finally {
        await end();
      }
    });
  });

  describe('validation', () => {
    const long = (n: number) => 'x'.repeat(n);
    const bad: [string, Record<string, unknown>, string][] = [
      [
        'an address with a header injection',
        { recipientAddress: 'a@example.org\r\nBcc: b@example.org' },
        'recipientAddress',
      ],
      ['an address list', { recipientAddress: 'a@example.org,b@example.org' }, 'recipientAddress'],
      ['a subject with a line break', { subject: 'Hi\r\nBcc: x@example.org' }, 'subject'],
      ['a text longer than 100000', { text: long(100_001) }, 'text'],
      ['a template key that is not a key', { template: 'Welcome Mail' }, 'template'],
      ['a field nobody knows', { cc: 'x@example.org' }, ''],
      [
        'a sensitive message on the webhook',
        { channel: 'webhook', sensitive: true, recipientAddress: undefined },
        'sensitive',
      ],
    ];
    it.each(bad)(
      'rejects %s with 422 and names the field, never the value',
      async (_label, override, path) => {
        const t = await harness.start();
        const error = await t.mail.send(mail(override as never)).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(Invalid);
        const body = JSON.stringify((error as Invalid).errors) + (error as Invalid).message;
        if (path) expect(body).toContain(path);
        for (const key of ['recipientAddress', 'subject', 'text']) {
          const value = override[key];
          if (typeof value === 'string' && value.length > 5 && value.length < 100)
            expect(body).not.toContain(value);
        }
        expect(await t.deliveries()).toEqual([]);
      },
    );
  });
});

describe('status', () => {
  it('is denied to anonymous (401) and to a user without the permission (403)', async () => {
    const t = await harness.start();
    await expect(
      t.notifications.status({ kind: 'anonymous', roles: [] } as never),
    ).rejects.toBeInstanceOf(Unauthorized);
    const plain = await t.actorOf('user');
    await expect(t.notifications.status(plain)).rejects.toBeInstanceOf(Forbidden);
    const reviewer = await t.actorOf('reviewer');
    await expect(t.notifications.status(reviewer)).rejects.toBeInstanceOf(Forbidden);
  });

  it('shows an administrator the counts, that email goes nowhere, and no address', async () => {
    const t = await harness.start();
    await t.mail.send(mail({ recipientAddress: 'ada@example.org', subject: 'A private subject' }));
    const admin = await t.actorOf('admin');
    const status = await t.notifications.status(admin);
    expect(status).toEqual({
      emailTransport: 'none',
      transportIsNone: true,
      webhookEnabled: false,
      counts: { queued: 1, sending: 0, sent: 0, dead: 0 },
      sentWithoutTransport: 0,
      lastErrors: [],
    });
    expect(JSON.stringify(status)).not.toContain('ada@example.org');
  });
});
