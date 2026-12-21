// The administration routes through the whole pipeline on real Postgres: deactivation, the permissions
// of a role, and what an access token may show. The denied cases are in
// defect-01.privilege-escalation.test.ts.
import { describe, expect, it } from 'vitest';
import { PASSWORD, useIdentityApp, type Reply } from './testing/identity-app.ts';

const app = useIdentityApp();
type Started = Awaited<ReturnType<typeof app.start>>;
type Who = { cookie: string; csrf: string };
const as = (who: Who) => ({ cookie: who.cookie, csrf: who.csrf });
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const start = () => app.start({ sessionCacheTtlMs: 0, tokenCacheTtlMs: 0 });
const dispatch = async (s: Started) => {
  while ((await s.kernel.dispatcher.dispatchOnce()) > 0) {
    // run until the outbox is quiet
  }
};
const trail = async (s: Started, where: string) =>
  (await s.kernel.pool.query(`select * from audit_event where ${where} order by occurred_at, id`))
    .rows as Record<string, unknown>[];
const list = (reply: Reply) =>
  reply.body as { metadata: { totalCount: number }; result: Record<string, unknown>[] };

describe('GET /users', () => {});

describe('POST /users/{id}/deactivate', () => {
  it('closes the account, ends its sessions at once, refuses its sign-in and its token, and is audited [ASVS-7.4.2]', async () => {
    const s = await start();
    const admin = await s.signedIn('root', { roles: ['admin'] });
    const target = await s.signedIn('target');
    const phone = await s.post('/auth/login', { body: { username: 'target', password: PASSWORD } });
    const made = await s.post('/tokens', {
      ...as(target),
      body: { name: 'ci', scopes: ['core.identity.me.read'] },
    });
    const { token } = made.body as { token: string };
    expect(
      (await s.get('/auth/me', { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(200);

    const reply = await s.post(`/users/${target.user.id}/deactivate`, as(admin));

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ id: target.user.id, status: 'deactivated' });
    expect((await s.get('/auth/me', { cookie: target.cookie })).status).toBe(401);
    expect((await s.get('/auth/me', { cookie: phone.cookie })).status).toBe(401);
    expect(
      (await s.get('/auth/me', { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(401);
    const again = await s.post('/auth/login', { body: { username: 'target', password: PASSWORD } });
    expect(again.status).toBe(401); // the same answer as a wrong password
    expect(again.cookie).toBeUndefined();

    await dispatch(s);
    const [request] = await trail(
      s,
      "path = '/api/internal/users/{id}/deactivate' and source = 'api'",
    );
    expect(request).toMatchObject({ outcome: 'ok', status: 200, user_id: admin.user.id });
    const [event] = await trail(s, "action = 'identity.user.deactivated@1'");
    expect(event).toMatchObject({
      user_id: admin.user.id,
      subject_type: 'user',
      subject_id: target.user.id,
    });
  });
});

describe('PUT /roles/{key}/permissions', () => {
  const put = (s: Started, who: Who, key: string, permissions: string[]) =>
    s.call('PUT', `/roles/${key}/permissions`, { ...as(who), body: { permissions } });

  it('replaces the permissions of a role, takes effect at once, emits one event and is audited', async () => {
    const s = await start();
    const admin = await s.signedIn('root', { roles: ['admin'] });
    const member = await s.signedIn('member', { roles: ['reviewer'] });
    expect((await s.get('/users/pending', as(member))).status).toBe(403);

    const reply = await put(s, admin, 'reviewer', [
      'core.identity.user.list-pending',
      'core.identity.me.read',
    ]);

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      key: 'reviewer',
      permissions: ['core.identity.me.read', 'core.identity.user.list-pending'],
    });
    expect((await s.get('/users/pending', as(member))).status).toBe(200);

    await dispatch(s);
    const [request] = await trail(
      s,
      "path = '/api/internal/roles/{key}/permissions' and source = 'api'",
    );
    expect(request).toMatchObject({ outcome: 'ok', status: 200, user_id: admin.user.id });
    const [event] = await trail(s, "action = 'authz.role.permissions.changed@1'");
    expect(event).toMatchObject({ subject_type: 'role', subject_id: 'reviewer' });

    // Saving the same set again changes nothing and leaves no second event.
    await put(s, admin, 'reviewer', ['core.identity.me.read', 'core.identity.user.list-pending']);
    await dispatch(s);
    expect(await trail(s, "action = 'authz.role.permissions.changed@1'")).toHaveLength(1);
  });
});

describe('GET /account/permissions', () => {
  it('shows an access token only the scopes it names that its owner holds (scope ∩ owner), and needs the scope itself', async () => {
    const s = await start();
    const plain = await s.signedIn('plain');
    const made = await s.post('/tokens', {
      ...as(plain),
      body: {
        name: 'narrow',
        scopes: ['core.authz.account.read', 'core.identity.me.read', 'core.authz.role.manage'],
      },
    });
    const { token } = made.body as { token: string };
    const viaToken = await s.get('/account/permissions', { headers: bearer(token) });
    expect(list(viaToken).result.map((p) => p.id)).toEqual([
      'core.authz.account.read',
      'core.identity.me.read',
    ]);
    const without = await s.post('/tokens', {
      ...as(plain),
      body: { name: 'blind', scopes: ['core.identity.me.read'] },
    });
    const blind = (without.body as { token: string }).token;
    expect((await s.get('/account/permissions', { headers: bearer(blind) })).status).toBe(403);
  });
});
