// The session routes through the whole pipeline on real Postgres (ADR 0025): the caller's own list,
// ending a session, re-authenticating with the password, the 401 `reauthentication-required` that
// sensitive changes answer without a recent authentication, and the administrators' termination.
import { describe, expect, it } from 'vitest';
import { PASSWORD, useIdentityApp, type Reply } from './testing/identity-app.ts';

const app = useIdentityApp();
const UNKNOWN = '019a0000-0000-7000-8000-000000000000';
type Started = Awaited<ReturnType<typeof app.start>>;
type Who = { cookie: string; csrf: string };
const as = (who: Who) => ({ cookie: who.cookie, csrf: who.csrf });

const start = () => app.start({ sessionCacheTtlMs: 0 });

/** The caller proved who they are a long time ago (all their sessions). */
const makeStale = (s: Started) =>
  s.kernel.pool.query(
    "update identity_session set authenticated_at = now() - interval '2 hours', created_at = now() - interval '2 hours'",
  );
const problem = (reply: Reply) => reply.body as { type: string; title: string; status: number };
const isProblem = (reply: Reply) =>
  (reply.res.headers.get('content-type') ?? '').startsWith('application/problem+json');
const sessionIds = async (s: Started, userId: string) =>
  (
    await s.kernel.pool.query<{ id: string }>(
      'select id from identity_session where user_id = $1 and revoked_at is null order by created_at, id',
      [userId],
    )
  ).rows.map((r) => r.id);
const dispatch = async (s: Started) => {
  while ((await s.kernel.dispatcher.dispatchOnce()) > 0) {
    // run until the outbox is quiet
  }
};
const trail = async (s: Started, where: string, params: unknown[] = []) =>
  (
    await s.kernel.pool.query(
      `select * from audit_event where ${where} order by occurred_at, id`,
      params,
    )
  ).rows as Record<string, unknown>[];
/** A second session of the same account (another browser), as the login route makes it. */
async function secondSession(s: Started, username: string) {
  const reply = await s.post('/auth/login', { body: { username, password: PASSWORD } });
  expect(reply.status).toBe(200);
  return { cookie: reply.cookie!, csrf: (reply.body as { csrfToken: string }).csrfToken };
}

describe('GET /account/sessions', () => {
  it('lists the caller’s own sessions with times and the current marker, and nothing that could be used', async () => {
    const s = await start();
    const laptop = await s.signedIn('alice');
    const phone = await secondSession(s, 'alice');
    await s.signedIn('bobby');

    const reply = await s.get('/account/sessions', as(phone));

    expect(reply.status).toBe(200);
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    const body = reply.body as {
      metadata: { currentPage: number; totalCount: number };
      result: { id: string; createdAt: string; lastSeenAt: string; current: boolean }[];
    };
    expect(body.metadata).toMatchObject({ currentPage: 0, totalCount: 2 });
    expect(body.result).toHaveLength(2);
    for (const item of body.result) {
      expect(Object.keys(item).sort()).toEqual(['createdAt', 'current', 'id', 'lastSeenAt']);
      expect(new Date(item.createdAt).getTime()).not.toBeNaN();
    }
    expect(body.result.map((r) => r.current)).toEqual([true, false]); // newest first: the phone
    const ids = await sessionIds(s, laptop.user.id);
    expect(body.result.map((r) => r.id).sort()).toEqual([...ids].sort());
    // Neither the cookie value, nor its hash, nor a device or an address is in the answer.
    const text = JSON.stringify(reply.body);
    expect(text).not.toContain(laptop.cookie);
    expect(text).not.toContain(phone.cookie);
    expect(text).not.toMatch(/secret|hash|agent|address|ip"/i);
  });
});

describe('DELETE /account/sessions/{id}', () => {
  it('ends another session of the caller at once, and not the one that asked', async () => {
    const s = await start();
    const laptop = await s.signedIn('alice');
    const phone = await secondSession(s, 'alice');
    const [phoneId] = (
      (await s.get('/account/sessions', as(laptop))).body as {
        result: { id: string; current: boolean }[];
      }
    ).result.filter((r) => !r.current);

    const reply = await s.call('DELETE', `/account/sessions/${phoneId!.id}`, as(laptop));

    expect(reply.status).toBe(204);
    expect(reply.cookie).toBeUndefined(); // it was not this browser's session
    expect((await s.get('/auth/me', { cookie: phone.cookie })).status).toBe(401);
    expect((await s.get('/auth/me', { cookie: laptop.cookie })).status).toBe(200);
  });

  it('answers a session of somebody else exactly like an unknown id (404), and ends nothing', async () => {
    const s = await start();
    const alice = await s.signedIn('alice');
    const bob = await s.signedIn('bobby');
    const [theirs] = await sessionIds(s, bob.user.id);

    const foreign = await s.call('DELETE', `/account/sessions/${theirs}`, as(alice));
    const unknown = await s.call('DELETE', `/account/sessions/${UNKNOWN}`, as(alice));

    expect([foreign.status, unknown.status]).toEqual([404, 404]);
    expect(isProblem(foreign) && isProblem(unknown)).toBe(true);
    const withoutRequestId = (reply: Reply) => ({
      ...(reply.body as Record<string, unknown>),
      requestId: undefined,
    });
    expect(withoutRequestId(foreign)).toEqual(withoutRequestId(unknown));
    expect((await s.get('/auth/me', { cookie: bob.cookie })).status).toBe(200);
  });
});

describe('recent authentication on the routes', () => {
  it('ending a session needs it: 401 reauthentication-required, then it works after the password [ASVS-7.5.2]', async () => {
    const s = await start();
    const laptop = await s.signedIn('alice');
    const phone = await secondSession(s, 'alice');
    const [phoneId] = (
      (await s.get('/account/sessions', as(laptop))).body as {
        result: { id: string; current: boolean }[];
      }
    ).result.filter((r) => !r.current);
    await makeStale(s);

    const refused = await s.call('DELETE', `/account/sessions/${phoneId!.id}`, as(laptop));
    expect(refused.status).toBe(401);
    expect(isProblem(refused)).toBe(true);
    expect(problem(refused)).toMatchObject({ type: 'reauthentication-required', status: 401 });
    expect((await s.get('/auth/me', { cookie: phone.cookie })).status).toBe(200); // not ended

    const again = await s.post('/account/reauthenticate', {
      ...as(laptop),
      body: { password: PASSWORD },
    });
    expect(again.status).toBe(204);
    expect((await s.call('DELETE', `/account/sessions/${phoneId!.id}`, as(laptop))).status).toBe(
      204,
    );
    expect((await s.get('/auth/me', { cookie: phone.cookie })).status).toBe(401);
  });

  it('changing the email address needs it, and works after re-authenticating [ASVS-7.5.1]', async () => {
    const s = await start();
    const alice = await s.signedIn('alice');
    await makeStale(s);

    const refused = await s.call('PATCH', '/account/profile', {
      ...as(alice),
      body: { email: 'new@example.org' },
    });
    expect(refused.status).toBe(401);
    expect(problem(refused).type).toBe('reauthentication-required');
    expect((await s.get('/account/profile', as(alice))).body).toMatchObject({ pendingEmail: null });

    await s.post('/account/reauthenticate', { ...as(alice), body: { password: PASSWORD } });
    const done = await s.call('PATCH', '/account/profile', {
      ...as(alice),
      body: { email: 'new@example.org' },
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ pendingEmail: 'new@example.org' });
  });
});

describe('POST /account/reauthenticate', () => {
  it('answers 204 for the right password and 422 for a wrong one, without repeating it', async () => {
    const s = await start();
    const alice = await s.signedIn('alice');
    await makeStale(s);
    const wrong = await s.post('/account/reauthenticate', {
      ...as(alice),
      body: { password: 'definitely not it' },
    });
    expect(wrong.status).toBe(422);
    expect(isProblem(wrong)).toBe(true);
    expect(JSON.stringify(wrong.body)).not.toContain('definitely not it');
    const ok = await s.post('/account/reauthenticate', {
      ...as(alice),
      body: { password: PASSWORD },
    });
    expect(ok.status).toBe(204);
    expect(s.logText()).not.toContain('definitely not it');
    expect(s.logText()).not.toContain(PASSWORD);
  });
});

describe('POST /users/{id}/sessions/revoke', () => {
  it('ends every session of that user at once, nobody else’s, and is audited with the count [ASVS-7.4.5]', async () => {
    const s = await start();
    const admin = await s.signedIn('root', { roles: ['admin'] });
    const victim = await s.signedIn('victim');
    const victimPhone = await secondSession(s, 'victim');
    const bystander = await s.signedIn('bystander');

    const reply = await s.post(`/users/${victim.user.id}/sessions/revoke`, as(admin));

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ revoked: 2 });
    expect((await s.get('/auth/me', { cookie: victim.cookie })).status).toBe(401);
    expect((await s.get('/auth/me', { cookie: victimPhone.cookie })).status).toBe(401);
    expect((await s.get('/auth/me', { cookie: bystander.cookie })).status).toBe(200);
    expect((await s.get('/auth/me', { cookie: admin.cookie })).status).toBe(200);

    await dispatch(s);
    const [request] = await trail(
      s,
      "path = '/api/internal/users/{id}/sessions/revoke' and source = 'api'",
    );
    expect(request).toMatchObject({ outcome: 'ok', status: 200, user_id: admin.user.id });
    const [event] = await trail(s, "action = 'identity.sessions.revoked@1'");
    expect(event).toMatchObject({
      user_id: admin.user.id,
      subject_type: 'user',
      subject_id: victim.user.id,
      payload: { count: 2 },
    });
  });
});

describe('POST /system/sessions/revoke-all', () => {
  it('ends every session of every user except the administrator’s own, and records the count [ASVS-7.4.5]', async () => {
    const s = await start();
    const admin = await s.signedIn('root', { roles: ['admin'] });
    const adminPhone = await secondSession(s, 'root');
    const alice = await s.signedIn('alice');
    const bob = await s.signedIn('bobby');

    const reply = await s.post('/system/sessions/revoke-all', as(admin));

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ revoked: 3 });
    expect((await s.get('/auth/me', { cookie: admin.cookie })).status).toBe(200); // not locked out
    expect((await s.get('/auth/me', { cookie: adminPhone.cookie })).status).toBe(401);
    expect((await s.get('/auth/me', { cookie: alice.cookie })).status).toBe(401);
    expect((await s.get('/auth/me', { cookie: bob.cookie })).status).toBe(401);

    await dispatch(s);
    const [event] = await trail(s, "action = 'identity.sessions.revokedAll@1'");
    expect(event).toMatchObject({ user_id: admin.user.id, payload: { count: 3 } });
    const [request] = await trail(
      s,
      "path = '/api/internal/system/sessions/revoke-all' and source = 'api'",
    );
    expect(request).toMatchObject({ outcome: 'ok', status: 200 });
  });
});
