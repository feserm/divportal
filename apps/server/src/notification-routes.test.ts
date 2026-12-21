// The notification routes through the whole pipeline, on real Postgres and the real core.identity: an
// inbox item of someone else is answered like an unknown one, and a sensitive mail leaves nothing behind.
// What the routes do is covered by the core-notifications service tests.
import { makeInboxItem, tablesContaining } from '@divportal/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { useIdentityApp, type Reply } from './testing/identity-app.ts';

const app = useIdentityApp();
const session = (who: { cookie: string; csrf: string }) => ({ cookie: who.cookie, csrf: who.csrf });
const problem = (reply: Reply) => reply.res.headers.get('content-type') ?? '';
type Envelope = {
  metadata: { currentPage: number; pageSize: number; totalCount: number; totalPages: number };
  result: Record<string, unknown>[];
};

describe('the inbox', () => {
  it('answers 403 for another user’s item, and the same for an id that does not exist, changing nothing', async () => {
    const s = await app.start();
    const alice = await s.signedIn('alice');
    const bob = await s.signedIn('bob');
    const theirs = await makeInboxItem(s.kernel.pool, { userId: bob.user.id });
    const replies = [
      await s.post(`/notifications/inbox/${theirs.id}/read`, session(alice)),
      await s.call('DELETE', `/notifications/inbox/${theirs.id}`, session(alice)),
      await s.post(`/notifications/inbox/${randomUUID()}/read`, session(alice)),
      await s.call('DELETE', `/notifications/inbox/${randomUUID()}`, session(alice)),
    ];
    for (const reply of replies) {
      expect(reply.status).toBe(403); // not 404: no oracle for other people's items
      expect(problem(reply)).toContain('application/problem+json');
      expect(JSON.stringify(reply.body)).not.toContain(bob.user.id);
    }
    // The foreign item and the unknown one are indistinguishable.
    expect(replies[0]!.body).toMatchObject({ status: 403, title: 'Forbidden' });
    expect({ ...(replies[0]!.body as object), requestId: 0, instance: 0 }).toEqual({
      ...(replies[2]!.body as object),
      requestId: 0,
      instance: 0,
    });
    expect((await s.get('/notifications/inbox/unread-count', session(bob))).body).toEqual({
      count: 1,
    });
  });
});

describe('what a mail leaves in the inbox', () => {
  it('is never stopped for a mandatory template, and a sensitive one leaves nothing in the inbox, in any table, event or log', async () => {
    const s = await app.start();
    const alice = await s.signedIn('alice');
    await s.call('PUT', '/preferences/notifications.preferences', {
      ...session(alice),
      body: { value: { security: { email: false, inApp: false } } },
    });
    const token = `tok${randomUUID().replaceAll('-', '')}`;
    await s.kernel.db.tx((tx) =>
      s.notifications.enqueueTemplate(tx, {
        template: 'identity.password-reset',
        data: { resetUrl: `https://example.org/reset#token=${token}`, validForMinutes: 30 },
        recipient: { address: 'alice@example.org', userId: alice.user.id },
        inApp: true,
      }),
    );
    // Mandatory: the switch is ignored and the mail is queued.
    expect((await s.mail.of('identity.password-reset')).map((m) => m.to)).toEqual([
      'alice@example.org',
    ]);
    // Sensitive: no inbox item, whatever the flag says.
    expect(((await s.get('/notifications/inbox', session(alice))).body as Envelope).result).toEqual(
      [],
    );

    // The link is in the queued row only; once the mail is sent it is nowhere.
    expect(await tablesContaining(s.kernel.pool, token)).toEqual(['notify_delivery']);
    await s.notifications.deliverDue();
    expect(await tablesContaining(s.kernel.pool, token)).toEqual([]);
    expect(s.logText()).not.toContain(token);
  });
});
