// The mails core.identity queues, through the real core.notifications: which mail goes to whom, in
// which language, that it is queued in the same transaction as the work (a rollback sends nothing),
// and that registering with a taken address looks like registering with a new one.
import { makePreference, makeRoleAssignment, makeUser, type Mailbox } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { failOutbox } from '../test/mail.ts';
import { makeMember, useIdentity } from '../test/harness.ts';

const identity = useIdentity();
const PASSWORD = 'correct horse battery';
const input = { username: 'alice', email: 'alice@example.org', password: PASSWORD };

const actorOf = (user: { id: string; username: string }, sessionId?: string) =>
  ({
    kind: 'user',
    userId: user.id,
    username: user.username,
    roles: [],
    via: 'session',
    sessionId,
  }) as const;

async function withAdmins(
  ...admins: { username: string; email: string | null; locale?: string }[]
) {
  const started = await identity.start();
  const made = [];
  for (const admin of admins) {
    const user = await makeUser(started.kernel.pool, {
      username: admin.username,
      email: admin.email,
      status: 'active',
    });
    await makeRoleAssignment(started.kernel.pool, user, 'admin');
    if (admin.locale) {
      await makePreference(started.kernel.pool, user, 'notifications.locale', admin.locale);
    }
    made.push(user);
  }
  return { ...started, admins: made };
}

/** The inbox items of the whole instance, as (template, owner): what core.notifications wrote next to the mails. */
const inbox = async (kernel: { pool: { query: (sql: string) => Promise<{ rows: unknown[] }> } }) =>
  (
    (await kernel.pool.query(
      'select template, user_id, link, read_at from notify_inbox_item order by template, user_id',
    )) as {
      rows: { template: string; user_id: string; link: string | null; read_at: Date | null }[];
    }
  ).rows;

const kinds = async (mail: Mailbox) => (await mail.all()).map((m) => [m.template, m.to]);

describe('registering: the new address', () => {
  it('queues the welcome mail, the confirmation link and one mail per administrator', async () => {
    const { identity: id, mail } = await withAdmins(
      { username: 'root', email: 'root@example.org' },
      { username: 'second', email: 'second@example.org' },
    );
    const user = (await id.accounts.register(input))!;

    const queued = await mail.all();
    expect(queued.map((m) => [m.template, m.to]).sort()).toEqual(
      [
        ['identity.welcome', 'alice@example.org'],
        ['identity.email-verification', 'alice@example.org'],
        ['identity.registration-request', 'root@example.org'],
        ['identity.registration-request', 'second@example.org'],
      ].sort(),
    );
    const welcome = queued.find((m) => m.template === 'identity.welcome')!;
    expect(welcome).toMatchObject({ userId: user.id, sensitive: false, status: 'queued' });
    expect(welcome.text).toContain('usually within 1 to 2 business days');
    const request = queued.find((m) => m.to === 'root@example.org')!;
    expect(request.subject).toBe('Registration request from alice');
    expect(request.text).toContain('alice (alice@example.org)');
    expect(request.text).toContain('/admin/users/pending');
  });

  it('queues nothing, and creates no account, when the event cannot be written (rollback)', async () => {
    const {
      kernel,
      identity: id,
      mail,
    } = await withAdmins({ username: 'root', email: 'root@example.org' });
    await failOutbox(kernel);
    await expect(id.accounts.register(input)).rejects.toThrow();
    // The mails are queued before the event, so they were inserted and then rolled back with it.
    expect(await mail.all()).toEqual([]);
    expect(
      (await kernel.pool.query("select 1 from identity_user where username = 'alice'")).rows,
    ).toEqual([]);
    expect((await kernel.pool.query('select 1 from identity_mail_token')).rows).toEqual([]);
  });
});

/** The rate-limiter key of an address's mail budget (ADR 0012: the hash of the lower-cased address). */
async function bucketKey(address: string): Promise<string> {
  const { createHash } = await import('node:crypto');
  return `identity.mail:${createHash('sha256').update(address.toLowerCase()).digest('hex')}`;
}

describe('registering with a taken address (register without revealing)', () => {
  async function owner(started: Awaited<ReturnType<typeof identity.start>>, overrides = {}) {
    const user = await makeMember(started.kernel.pool, {
      username: 'owner',
      email: 'alice@example.org',
      ...overrides,
    });
    await started.kernel.pool.query("update identity_user set status = 'active' where id = $1", [
      user.id,
    ]);
    return user;
  }

  it('creates nothing, answers like the new path, and mails the owner a notice', async () => {
    const started = await withAdmins({ username: 'root', email: 'root@example.org' });
    const holder = await owner(started);
    const result = await started.identity.accounts.register(input);
    expect(result).toBeUndefined(); // the route answers 202 for this and for a created account
    expect(await kinds(started.mail)).toEqual([['identity.register-attempt', 'alice@example.org']]);
    const notice = (await started.mail.all())[0]!;
    expect(notice).toMatchObject({ userId: holder.id, sensitive: false });
    expect(notice.text).toContain('/forgot-password');
    expect(notice.text).toContain('/login');
    expect(notice.text).not.toContain('#token=');
    // No account, no auth method, no token, no event, and no mail to the administrators.
    expect(
      (await started.kernel.pool.query("select 1 from identity_user where username = 'alice'"))
        .rows,
    ).toEqual([]);
    expect((await started.kernel.pool.query('select 1 from identity_mail_token')).rows).toEqual([]);
    expect(
      (await started.kernel.pool.query("select 1 from kernel_outbox where name like 'identity.%'"))
        .rows,
    ).toEqual([]);
  });

  it('spends the address’s mail budget on both paths, by the same amount', async () => {
    const started = await withAdmins();
    const { kernel, identity: id } = started;
    await owner(started, { email: 'taken@example.org', username: 'owner' });
    await id.accounts.register({ ...input, username: 'new1', email: 'fresh@example.org' });
    await id.accounts.register({ ...input, username: 'new2', email: 'taken@example.org' });
    const tokensLeft = async (address: string) =>
      Number(
        (
          await kernel.pool.query<{ tokens: number }>(
            'select tokens from kernel_rate_bucket where key = $1',
            [await bucketKey(address)],
          )
        ).rows[0]!.tokens,
      );
    const fresh = await tokensLeft('fresh@example.org');
    const taken = await tokensLeft('taken@example.org');
    expect(Math.round(fresh)).toBe(2);
    expect(Math.round(taken)).toBe(Math.round(fresh));
  });
});

describe('approving and rejecting', () => {
  async function pending(locale?: string) {
    const started = await identity.start();
    const admin = await makeUser(started.kernel.pool, { status: 'active' });
    await makeRoleAssignment(started.kernel.pool, admin, 'admin');
    const applicant = await makeUser(started.kernel.pool, {
      username: 'carol',
      email: 'carol@example.org',
      status: 'pending',
    });
    if (locale)
      await makePreference(started.kernel.pool, applicant, 'notifications.locale', locale);
    return { ...started, admin, applicant };
  }

  it('approving queues the approved mail, with a sign-in link, in the person’s language', async () => {
    const { identity: id, mail, admin, applicant } = await pending('de');
    await id.approval.approve(actorOf(admin), applicant.id);
    expect(await mail.all()).toMatchObject([
      {
        template: 'identity.approved',
        to: 'carol@example.org',
        userId: applicant.id,
        locale: 'de',
        subject: 'Ihr Konto bei DivPortal wurde freigegeben',
      },
    ]);
    expect((await mail.all())[0]!.text).toContain('/login');
  });
});

describe('changing the address in the profile', () => {});

describe('which mails also earn an inbox item (M5 sprint 4)', () => {
  it('a mail that carries a credential never goes to an inbox', async () => {
    const started = await withAdmins({ username: 'root', email: 'root@example.org' });
    await started.identity.accounts.register(input);
    const templates = (await inbox(started.kernel)).map((item) => item.template);
    for (const template of [
      'identity.welcome',
      'identity.email-verification',
      'identity.password-reset',
      'identity.oidc-link',
      'identity.rejected',
    ]) {
      expect(templates).not.toContain(template);
    }
  });
});
