// The profile on real Postgres: reading and editing one's own, the address change that waits for
// its confirmation, and what a refusal or a rollback leaves behind.
import {
  ANONYMOUS,
  Forbidden,
  Invalid,
  ReauthenticationRequired,
  Unauthorized,
  type Actor,
  type UserActor,
} from '@divportal/contracts';
import { makeAuthMethod } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { makeMember, useIdentity } from '../test/harness.ts';
import { failOutbox, tokenFrom } from '../test/mail.ts';
import { TooManyRequests } from './errors.ts';

const identity = useIdentity();

type Pool = { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> };
const rows = async (kernel: { pool: Pool }, sql: string, values?: unknown[]) =>
  (await kernel.pool.query(sql, values)).rows as Record<string, unknown>[];
/** The session row of each user a test made one for, so that "this session" exists (ADR 0025). */
const sessionIds = new Map<string, string>();
const withSession = async (
  id: { sessions: { create(userId: string): Promise<{ sessionId: string }> } },
  user: { id: string },
) => void sessionIds.set(user.id, (await id.sessions.create(user.id)).sessionId);
const actorOf = (
  user: { id: string; username: string },
  via: 'session' | 'token' = 'session',
): UserActor => ({
  kind: 'user',
  userId: user.id,
  username: user.username,
  roles: [],
  via,
  ...(via === 'session' && sessionIds.has(user.id) ? { sessionId: sessionIds.get(user.id) } : {}),
});

async function start() {
  const started = await identity.start();
  const alice = await makeMember(started.kernel.pool, {
    username: 'alice',
    email: 'alice@example.org',
    emailVerified: true,
  });
  await makeAuthMethod(started.kernel.pool, alice);
  await withSession(started.identity, alice);
  return { ...started, alice, profile: started.identity.profile };
}

describe('get', () => {
  it('shows the caller’s own profile, and only that', async () => {
    const { kernel, profile, alice } = await start();
    await makeMember(kernel.pool, { username: 'bobby', email: 'bobby@example.org' });
    expect(await profile.get(actorOf(alice))).toEqual({
      username: 'alice',
      displayName: null,
      email: 'alice@example.org',
      emailVerified: true,
      pendingEmail: null,
      bio: null,
      avatarHash: null,
    });
  });

  it('refuses an anonymous caller (401) and a caller with an access token (403)', async () => {
    const { profile, alice } = await start();
    await expect(profile.get(ANONYMOUS)).rejects.toBeInstanceOf(Unauthorized);
    await expect(profile.get(actorOf(alice, 'token'))).rejects.toBeInstanceOf(Forbidden);
  });
});

describe('update: name and bio', () => {
  it('changes them, trims them, and emits an event with the field names and no values', async () => {
    const { kernel, profile, alice } = await start();
    const result = await profile.update(actorOf(alice), {
      displayName: '  Alice Liddell ',
      bio: 'Line one\r\nLine two\n\tindented  ',
    });
    expect(result).toMatchObject({
      displayName: 'Alice Liddell',
      bio: 'Line one\nLine two\n\tindented',
    });
    expect(
      await rows(
        kernel,
        "select payload from kernel_outbox where name = 'identity.profile.updated@1'",
      ),
    ).toEqual([
      { payload: { userId: alice.id, username: 'alice', fields: ['displayName', 'bio'] } },
    ]);
  });

  it('changes only the caller’s own row [ASVS-8.2.2]', async () => {
    const { kernel, profile, alice } = await start();
    const bobby = await makeMember(kernel.pool, { username: 'bobby', email: 'bobby@example.org' });
    await profile.update(actorOf(alice), { displayName: 'Alice', bio: 'Mine' });
    expect(
      await rows(kernel, 'select display_name, bio from identity_user where id = $1', [bobby.id]),
    ).toEqual([{ display_name: null, bio: null }]);
  });

  it.each([
    ['an unknown field', { displayName: 'A', admin: true }],
    ['a username', { username: 'someone-else' }],
    ['a name that is too long', { displayName: 'x'.repeat(101) }],
    ['a name with a control character', { displayName: 'bell\u0007' }],
  ])('refuses %s (422) and changes nothing', async (_name, input) => {
    const { kernel, profile, alice } = await start();
    await expect(profile.update(actorOf(alice), input)).rejects.toBeInstanceOf(Invalid);
    expect(
      await rows(kernel, 'select display_name, bio from identity_user where id = $1', [alice.id]),
    ).toEqual([{ display_name: null, bio: null }]);
    expect(await rows(kernel, 'select 1 from kernel_outbox')).toEqual([]);
  });

  it('changes nothing when the event cannot be written (rollback)', async () => {
    const { kernel, profile, alice } = await start();
    await failOutbox(kernel);
    await expect(
      profile.update(actorOf(alice), { displayName: 'Alice', bio: 'About' }),
    ).rejects.toThrow();
    expect(
      await rows(kernel, 'select display_name, bio from identity_user where id = $1', [alice.id]),
    ).toEqual([{ display_name: null, bio: null }]);
  });
});

describe('update: the address', () => {
  it('keeps the old address until the new one is confirmed, then swaps it', async () => {
    const { identity: id, mail, profile, alice } = await start();
    const asked = await profile.update(actorOf(alice), { email: 'New@Example.org' });
    expect(asked).toMatchObject({
      email: 'alice@example.org',
      emailVerified: true,
      pendingEmail: 'New@Example.org',
    });
    expect((await mail.all()).map((m) => [m.template, m.to])).toEqual([
      ['identity.email-verification', 'New@Example.org'],
    ]);

    await id.recovery.confirmEmail({ token: tokenFrom((await mail.all())[0]) });
    expect(await profile.get(actorOf(alice))).toMatchObject({
      email: 'New@Example.org',
      emailVerified: true,
      pendingEmail: null,
    });
  });

  it('looks the same for an address another account holds: pending, but no mail, and the link is no use', async () => {
    const { kernel, identity: id, mail, profile, alice } = await start();
    await makeMember(kernel.pool, {
      username: 'bobby',
      email: 'bobby@example.org',
      emailVerified: true,
    });
    const free = await profile.update(actorOf(alice), { email: 'free@example.org' });
    const taken = await profile.update(actorOf(alice), { email: 'Bobby@Example.org' });
    expect(taken).toEqual({ ...free, pendingEmail: 'Bobby@Example.org' });
    expect((await mail.all()).map((m) => m.to)).toEqual(['free@example.org']); // bobby is not mailed
    expect((await id.users.findByEmail('bobby@example.org'))?.username).toBe('bobby');
  });

  it('answers 429 after five address changes in an hour', async () => {
    const { profile, alice } = await start();
    for (let i = 0; i < 5; i++)
      await profile.update(actorOf(alice), { email: `a${i}@example.org` });
    await expect(
      profile.update(actorOf(alice), { email: 'a9@example.org' }),
    ).rejects.toBeInstanceOf(TooManyRequests);
    // A change of name is not an address change and still works.
    await expect(profile.update(actorOf(alice), { displayName: 'Alice' })).resolves.toBeDefined();
  });

  it('changing the email address needs a recent authentication, and writes and spends nothing without it [ASVS-7.5.1]', async () => {
    const { kernel, identity: id, mail, profile, alice } = await start();
    // A session that began, and was last authenticated, two hours ago.
    const old = await id.sessions.create(alice.id, undefined, new Date(Date.now() - 2 * 3600_000));
    const stale: Actor = { ...actorOf(alice), sessionId: old.sessionId };

    const error = await profile
      .update(stale, { email: 'new@example.org' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ReauthenticationRequired);
    expect(error).toMatchObject({ status: 401, type: 'reauthentication-required' });
    expect(await mail.all()).toEqual([]);
    expect(await rows(kernel, 'select 1 from identity_mail_token')).toEqual([]);
    expect(await rows(kernel, 'select 1 from kernel_outbox')).toEqual([]);
    expect(await rows(kernel, 'select 1 from kernel_rate_bucket')).toEqual([]); // no budget spent either
    expect(await profile.get(stale)).toMatchObject({
      email: 'alice@example.org',
      pendingEmail: null,
    });

    // After the person has confirmed who they are, the same request works.
    await id.sessions.markAuthenticated(alice.id, old.sessionId);
    expect(await profile.update(stale, { email: 'new@example.org' })).toMatchObject({
      pendingEmail: 'new@example.org',
    });
  });

  it('stores nothing and mails nothing when the event cannot be written (rollback)', async () => {
    const { kernel, mail, profile, alice } = await start();
    await failOutbox(kernel);
    await expect(profile.update(actorOf(alice), { email: 'new@example.org' })).rejects.toThrow();
    expect(await rows(kernel, 'select 1 from identity_mail_token')).toEqual([]);
    expect(await mail.all()).toEqual([]);
  });
});
