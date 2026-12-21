// Defect 13 (FEATURES §5): the old app hid the registration form when "Local Accounts" was off but
// still accepted the request, and it accepted any text as an email address. The server enforces the
// setting and validates the address. Never weaken this test.
import { describe, expect, it } from 'vitest';
import { PASSWORD, settingsWith, useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();
const off = { settings: settingsWith({ localAccounts: false }) };
const registration = { username: 'alice', email: 'alice@example.org', password: PASSWORD };

describe('defect 13: local accounts', () => {
  it('cannot be registered when the setting is off, by calling the API directly', async () => {
    const { post, kernel } = await app.start(off);
    const reply = await post('/auth/register', { body: registration });
    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ status: 403 });
    expect((await kernel.pool.query('select 1 from identity_user')).rows).toEqual([]);
  });

  it('cannot sign in when the setting is off, even with the right password', async () => {
    const { post, kernel, identity } = await app.start(off);
    await identity.users.createUser({
      username: 'alice',
      email: 'alice@example.org',
      auth: { provider: 'local', password: PASSWORD },
      status: 'active',
    });
    const reply = await post('/auth/login', { body: { username: 'alice', password: PASSWORD } });
    expect(reply.status).toBe(403);
    expect(reply.cookie).toBeUndefined();
    expect((await kernel.pool.query('select 1 from identity_session')).rows).toEqual([]);
  });
});

describe('defect 13: turning local accounts off through the settings API', () => {
  const as = (who: { cookie: string; csrf: string }) => ({ cookie: who.cookie, csrf: who.csrf });
  const turnOff = (
    s: { call: Awaited<ReturnType<typeof app.start>>['call'] },
    who: { cookie: string; csrf: string },
    version = 0,
  ) =>
    s.call('PUT', '/settings/core.identity', {
      ...as(who),
      body: { version, values: { localAccounts: false } },
    });

  it('takes effect at once in the process that saved it: register and login answer 403', async () => {
    const s = await app.start();
    const boss = await s.signedIn('boss', { roles: ['admin'] });
    const member = await s.signedIn('member');
    expect((await turnOff(s, boss)).status).toBe(200);
    const register = await s.post('/auth/register', { body: registration });
    expect(register.status).toBe(403);
    const login = await s.post('/auth/login', { body: { username: 'member', password: PASSWORD } });
    expect(login.status).toBe(403);
    expect(login.cookie).toBeUndefined();
    expect(
      (await s.kernel.pool.query("select 1 from identity_user where username = 'alice'")).rows,
    ).toEqual([]);
    void member;
  });

  it('answers a taken address exactly like a new one while on, and 403 for both while off (no oracle through the setting)', async () => {
    const on = await app.start();
    await on.signedIn('holder', { email: 'alice@example.org' });
    const fresh = await on.post('/auth/register', {
      body: { ...registration, username: 'fresh', email: 'fresh@example.org' },
    });
    const taken = await on.post('/auth/register', { body: registration });
    expect(taken.status).toBe(fresh.status);
    expect(taken.body).toEqual(fresh.body);
    expect(taken.body).toEqual({ accepted: true });
    expect(taken.res.headers.get('content-type')).toBe(fresh.res.headers.get('content-type'));
    expect(taken.setCookie).toBeUndefined();
    // The owner of the taken address is told; nothing was created for it.
    expect((await on.mail.of('identity.register-attempt')).map((m) => m.to)).toEqual([
      'alice@example.org',
    ]);
    expect(await on.identity.users.findByUsername('alice')).toBeUndefined();

    const closed = await app.start(off);
    await closed.signedIn('holder', { email: 'alice@example.org' });
    const closedTaken = await closed.post('/auth/register', { body: registration });
    const closedFresh = await closed.post('/auth/register', {
      body: { ...registration, username: 'fresh', email: 'fresh@example.org' },
    });
    expect([closedTaken.status, closedFresh.status]).toEqual([403, 403]);
    const withoutId = (body: unknown) => ({ ...(body as object), requestId: undefined });
    expect(withoutId(closedTaken.body)).toEqual(withoutId(closedFresh.body));
    expect(await closed.mail.of('identity.register-attempt')).toEqual([]);
  });
});
