// The in-app inbox on real Postgres: how an item comes to be (same transaction as the mail, or alone),
// what the preferences do to it, what a sensitive template leaves out, and the service that serves the
// caller's own items and nobody else's. One kernel for the file: each test uses its own users.
import { Forbidden } from '@divportal/contracts';
import { makeInboxItem, tablesContaining } from '@divportal/testing';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { mail, useNotifications, type Started } from '../test/harness.ts';

const harness = useNotifications();
let t: Started;
beforeAll(async () => {
  t = await harness.startShared();
});

const user = () => ({ id: randomUUID() });
const itemsOf = async (userId: string) =>
  (
    await t.kernel.pool.query<{
      title: string;
      text: string;
      link: string | null;
      template: string;
      read_at: Date | null;
    }>('select * from notify_inbox_item where user_id = $1 order by created_at, id', [userId])
  ).rows;
const deliveriesTo = async (userId: string) =>
  (await t.deliveries()).filter((row) => row.recipient_user_id === userId);

describe('how an inbox item comes to be', () => {
  it('is written in the same transaction as the mail, from the same content', async () => {
    const u = user();
    const id = await t.mail.sendTemplate({
      template: 'fix.hello',
      data: { name: 'Ada' },
      recipient: { address: 'ada@example.org', userId: u.id },
      inApp: true,
    });
    expect((await t.delivery(id)).subject).toBe('Hello Ada');
    const items = await itemsOf(u.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      template: 'fix.hello',
      title: 'Hello Ada', // no heading: the subject
      text: 'Welcome, Ada.',
      link: null,
      read_at: null,
    });
  });

  it('is written alone when the person has no address, and then no delivery exists', async () => {
    const u = user();
    const id = await t.mail.sendTemplateOrNone({
      template: 'fix.hello',
      data: { name: 'Ada' },
      recipient: { userId: u.id },
      inApp: true,
    });
    expect(id).toBeNull();
    expect(await itemsOf(u.id)).toHaveLength(1);
    expect(await deliveriesTo(u.id)).toEqual([]);
  });

  it('rolls back with the mail: neither a delivery nor an item remains', async () => {
    const u = user();
    await expect(
      t.mail.sendTemplate(
        {
          template: 'fix.hello',
          data: { name: 'Ada' },
          recipient: { address: 'ada@example.org', userId: u.id },
          inApp: true,
        },
        { failAfter: true },
      ),
    ).rejects.toThrow(/failed after/);
    expect(await itemsOf(u.id)).toEqual([]);
    expect(await deliveriesTo(u.id)).toEqual([]);
  });
});

describe('a sensitive template and the inbox', () => {
  it('writes no item, whatever the flag says, and the token is nowhere once the mail is sent', async () => {
    const u = user();
    const token = `tok-${randomUUID()}`;
    await t.mail.sendTemplate({
      template: 'fix.secret-link',
      data: { link: `https://example.org/reset?token=${token}` },
      recipient: { address: 'ada@example.org', userId: u.id },
      inApp: true,
    });
    expect(await itemsOf(u.id)).toEqual([]);
    // Queued: the body is in the delivery row and in no other table.
    expect(await tablesContaining(t.kernel.pool, token)).toEqual(['notify_delivery']);
    const report = await t.notifications.deliverDue();
    expect(report.sent).toBeGreaterThanOrEqual(1);
    expect(await tablesContaining(t.kernel.pool, token)).toEqual([]);
    expect(t.logs.join('')).not.toContain(token);
  });
});

describe('raw enqueue with an inbox item', () => {
  it('drops a link that is not http(s)', async () => {
    const u = user();
    await t.mail.send(
      mail({ recipientUserId: u.id, inApp: { title: 't', text: '', link: 'ftp://example.org/x' } }),
    );
    expect((await itemsOf(u.id))[0]!.link).toBeNull();
  });
});

describe('the inbox service serves the caller’s own items', () => {
  it('lists them newest first with the id as the tie-break, in pages, and counts them', async () => {
    const a = await t.actorOf('user');
    const stamp = new Date('2026-01-01T10:00:00Z');
    const made = [];
    for (let i = 0; i < 5; i++) {
      made.push(
        await makeInboxItem(t.kernel.pool, {
          userId: a.userId,
          title: `Item ${i}`,
          // Two items share a time: the id decides.
          createdAt: new Date(stamp.getTime() + Math.floor(i / 2) * 1000),
        }),
      );
    }
    await makeInboxItem(t.kernel.pool, { title: 'Somebody else’s' });
    const first = await t.notifications.inbox.list(a, { page: 0, pageSize: 2 });
    const second = await t.notifications.inbox.list(a, { page: 1, pageSize: 2 });
    const third = await t.notifications.inbox.list(a, { page: 2, pageSize: 2 });
    expect(first.total).toBe(5);
    const expected = [...made]
      .sort(
        (x, y) =>
          y.created_at.getTime() - x.created_at.getTime() ||
          (x.id < y.id ? 1 : x.id > y.id ? -1 : 0),
      )
      .map((row) => row.id);
    expect([...first.items, ...second.items, ...third.items].map((i) => i.id)).toEqual(expected);
    expect(third.items).toHaveLength(1);
    expect(await t.notifications.inbox.unreadCount(a)).toBe(5);
  });

  it('marks one read (and keeps the first read time), then all', async () => {
    const a = await t.actorOf('user');
    const [one, two, three] = [
      await makeInboxItem(t.kernel.pool, { userId: a.userId }),
      await makeInboxItem(t.kernel.pool, { userId: a.userId }),
      await makeInboxItem(t.kernel.pool, { userId: a.userId }),
    ];
    const read = await t.notifications.inbox.markRead(a, one.id);
    expect(read.readAt).toBeInstanceOf(Date);
    expect(await t.notifications.inbox.unreadCount(a)).toBe(2);
    const again = await t.notifications.inbox.markRead(a, one.id);
    expect(again.readAt).toEqual(read.readAt);
    expect(await t.notifications.inbox.markAllRead(a)).toBe(2);
    expect(await t.notifications.inbox.unreadCount(a)).toBe(0);
    expect(await t.notifications.inbox.markAllRead(a)).toBe(0);
    void two;
    void three;
  });

  it('answers 403 for another user’s item and for an id that does not exist, and changes nothing [ASVS-8.2.2]', async () => {
    const a = await t.actorOf('user');
    const b = await t.actorOf('user');
    const theirs = await makeInboxItem(t.kernel.pool, { userId: b.userId });
    for (const id of [theirs.id, randomUUID(), 'not-a-uuid']) {
      await expect(t.notifications.inbox.markRead(a, id)).rejects.toBeInstanceOf(Forbidden);
      await expect(t.notifications.inbox.remove(a, id)).rejects.toBeInstanceOf(Forbidden);
    }
    const after = (
      await t.kernel.pool.query('select read_at from notify_inbox_item where id = $1', [theirs.id])
    ).rows;
    expect(after).toEqual([{ read_at: null }]);
    expect(await t.notifications.inbox.unreadCount(b)).toBe(1);
  });

  it('does not let mark-all-read touch other people’s items', async () => {
    const a = await t.actorOf('user');
    const b = await t.actorOf('user');
    await makeInboxItem(t.kernel.pool, { userId: b.userId });
    await t.notifications.inbox.markAllRead(a);
    expect(await t.notifications.inbox.unreadCount(b)).toBe(1);
  });

  it('needs the permissions: a user with no role is denied every method', async () => {
    const nobody = await t.actorOf();
    const item = await makeInboxItem(t.kernel.pool, { userId: nobody.userId });
    const page = { page: 0, pageSize: 10 };
    for (const call of [
      () => t.notifications.inbox.list(nobody, page),
      () => t.notifications.inbox.unreadCount(nobody),
      () => t.notifications.inbox.markRead(nobody, item.id),
      () => t.notifications.inbox.markAllRead(nobody),
      () => t.notifications.inbox.remove(nobody, item.id),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(Forbidden);
    }
    expect((await itemsOf(nobody.userId))[0]!.read_at).toBeNull();
  });
});

describe('the purge of an account', () => {
  it('removes every item of the user, in the caller’s transaction, and none of the others', async () => {
    const gone = user();
    const kept = user();
    await makeInboxItem(t.kernel.pool, { userId: gone.id });
    await makeInboxItem(t.kernel.pool, { userId: gone.id, readAt: new Date() });
    await makeInboxItem(t.kernel.pool, { userId: kept.id });
    const removed = await t.kernel.db.tx((tx) => t.notifications.removeInboxOfUser(tx, gone.id));
    expect(removed).toBe(2);
    expect(await itemsOf(gone.id)).toEqual([]);
    expect(await itemsOf(kept.id)).toHaveLength(1);
  });

  it('rolls back with the caller’s transaction', async () => {
    const u = user();
    await makeInboxItem(t.kernel.pool, { userId: u.id });
    await expect(
      t.kernel.db.tx(async (tx) => {
        await t.notifications.removeInboxOfUser(tx, u.id);
        throw new Error('the purge failed');
      }),
    ).rejects.toThrow(/purge failed/);
    expect(await itemsOf(u.id)).toHaveLength(1);
  });
});
