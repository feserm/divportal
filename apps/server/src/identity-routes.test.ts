// The routes of core.identity through the whole pipeline, on real Postgres.
import { describe, expect, it } from 'vitest';
import { PASSWORD, useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();
const registration = { username: 'alice', email: 'alice@example.org', password: PASSWORD };

describe('POST /auth/register', () => {
  it('creates a pending account and answers 202 { accepted: true } without a cookie, an id or any secret', async () => {
    const { post, logText, identity } = await app.start();
    const reply = await post('/auth/register', { body: registration });
    expect(reply.status).toBe(202);
    expect(reply.body).toEqual({ accepted: true });
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    expect(reply.setCookie).toBeUndefined();
    expect(await identity.users.findByUsername('alice')).toMatchObject({
      status: 'pending',
      emailVerified: false,
    });
    expect(JSON.stringify(reply.body)).not.toContain(PASSWORD);
    expect(logText()).not.toContain(PASSWORD);
  });

  it('answers 409 problem+json for a taken username, and the same 202 for a taken email address', async () => {
    const { post, identity } = await app.start();
    await post('/auth/register', { body: registration });
    const sameName = await post('/auth/register', {
      body: { ...registration, email: 'other@example.org' },
    });
    expect(sameName.status).toBe(409);
    expect(sameName.res.headers.get('content-type')).toContain('application/problem+json');
    const sameAddress = await post('/auth/register', {
      body: { ...registration, username: 'carol' },
    });
    expect(sameAddress.status).toBe(202);
    expect(sameAddress.body).toEqual({ accepted: true });
    expect(await identity.users.findByUsername('carol')).toBeUndefined();
  });
});

describe('POST /auth/login', () => {
  it('sets the session cookie with the right attributes and returns the user and a CSRF token', async () => {
    const { signedIn, post } = await app.start();
    await signedIn('alice');
    const reply = await post('/auth/login', { body: { username: 'alice', password: PASSWORD } });

    expect(reply.status).toBe(200);
    const { cookie, setCookie } = reply;
    expect(cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setCookie).toMatch(/^__Host-session=/);
    expect(setCookie).toMatch(/;\s*Path=\/(;|$)/);
    expect(setCookie).toMatch(/;\s*HttpOnly/i);
    expect(setCookie).toMatch(/;\s*Secure/i);
    expect(setCookie).toMatch(/;\s*SameSite=Lax/i);
    expect(setCookie).not.toMatch(/Domain=/i);
    expect(setCookie).toMatch(/Expires=/i);
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({
      user: expect.objectContaining({ username: 'alice', status: 'active' }) as unknown,
      csrfToken: expect.any(String) as unknown,
    });
    expect(JSON.stringify(reply.body)).not.toContain(cookie!);
  });

  it('gives an unknown user and a wrong password the same status and body', async () => {
    const { signedIn, post } = await app.start();
    await signedIn('alice');
    const unknown = await post('/auth/login', { body: { username: 'nobody', password: PASSWORD } });
    const wrong = await post('/auth/login', {
      body: { username: 'alice', password: 'wrong password' },
    });
    const strip = (body: unknown) => ({ ...(body as object), requestId: undefined });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(strip(unknown.body)).toEqual(strip(wrong.body));
    expect(unknown.setCookie).toBeUndefined();
    expect(wrong.setCookie).toBeUndefined();
  });

  it('ends the session of the cookie it was called with, and starts a new one [ASVS-7.2.4]', async () => {
    const { signedIn, post, get } = await app.start({ sessionCacheTtlMs: 60_000 });
    const first = await signedIn('alice');
    const again = await post('/auth/login', {
      body: { username: 'alice', password: PASSWORD },
      cookie: first.cookie,
      csrf: first.csrf,
    });
    expect((await get('/auth/me', { cookie: first.cookie })).status).toBe(401);
    expect((await get('/auth/me', { cookie: again.cookie })).status).toBe(200);
  });
});

describe('CSRF protection of cookie-authenticated writes (ADR 0007)', () => {
  it.each([
    ['no token', undefined],
    ['an empty token', ''],
    ['a made-up token', 'A'.repeat(43)],
  ])('refuses a write with %s, and the session survives', async (_n, csrf) => {
    const { signedIn, post, get } = await app.start();
    const { cookie } = await signedIn('alice');
    for (const path of ['/auth/logout', '/auth/logout-all']) {
      const reply = await post(path, { cookie, csrf });
      expect(reply.status).toBe(401);
      expect(reply.body).toMatchObject({ detail: expect.stringContaining('CSRF') as unknown });
    }
    expect((await get('/auth/me', { cookie })).status).toBe(200);
  });

  it('refuses the token of another session', async () => {
    const { signedIn, post } = await app.start();
    const alice = await signedIn('alice');
    const bob = await signedIn('bobby');
    expect((await post('/auth/logout', { cookie: alice.cookie, csrf: bob.csrf })).status).toBe(401);
  });

  it('refuses a token sent as the session id', async () => {
    const { signedIn, post } = await app.start();
    const { cookie } = await signedIn('alice');
    expect((await post('/auth/logout', { cookie, csrf: cookie })).status).toBe(401);
  });
});

describe('POST /auth/logout and /auth/logout-all', () => {
  it('logout answers 204 and clears the cookie', async () => {
    const { signedIn, post } = await app.start();
    const { cookie, csrf } = await signedIn('alice');
    const reply = await post('/auth/logout', { cookie, csrf });
    expect(reply.status).toBe(204);
    expect(reply.cookie).toBe('');
    expect(reply.setCookie).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
    expect(reply.setCookie).toMatch(/Secure/i);
  });
});

describe('secrets in logs and responses', () => {
  it('writes no password, session id, CSRF token or cookie to the log through register, login and logout', async () => {
    const { post, get, logText, kernel, lines } = await app.start();
    await post('/auth/register', { body: registration });
    await kernel.pool.query(`update identity_user set status = 'active'`);
    const wrong = await post('/auth/login', {
      body: { username: 'alice', password: 'wrong password 123' },
    });
    const login = await post('/auth/login', { body: { username: 'alice', password: PASSWORD } });
    const { csrfToken } = login.body as { csrfToken: string };
    await get('/auth/me', { cookie: login.cookie });
    await post('/auth/logout', { cookie: login.cookie, csrf: csrfToken }); // ok
    await post('/auth/logout', { cookie: login.cookie, csrf: csrfToken }); // the replay, a 401
    await post('/auth/login', { body: { username: 'alice' } }); // a 422
    await post('/auth/register', { body: { ...registration, email: 'not an email' } }); // a 422

    expect(wrong.status).toBe(401);
    expect(lines.length).toBeGreaterThan(5); // something was logged, so the absence below means something
    const text = logText();
    for (const secret of [
      PASSWORD,
      'wrong password 123',
      login.cookie!,
      csrfToken,
      login.setCookie!,
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/__Host-session=[A-Za-z0-9_-]{10}/);
    expect(text).not.toMatch(/set-cookie/i);
    expect(text).not.toMatch(/x-csrf-token/i);
    expect(text).not.toMatch(/\$argon2/);
    // The stored hash of the session is not logged either.
    const { rows } = await kernel.pool.query<{ secret_hash: string }>(
      'select secret_hash from identity_session',
    );
    for (const row of rows) expect(text).not.toContain(row.secret_hash);
  });

  it('puts no hash, secret or internal flag in any response', async () => {
    const { post, get, signedIn } = await app.start();
    const admin = await signedIn('admin', { roles: ['admin'] });
    await post('/auth/register', { body: registration });
    const bodies = [
      (await get('/auth/me', { cookie: admin.cookie })).body,
      (await get('/users/pending', { cookie: admin.cookie })).body,
      (await post('/auth/login', { body: { username: 'admin', password: PASSWORD } })).body,
    ];
    // `avatarHash` (the picture's public file hash, null here) is the one field allowed to say hash.
    expect(JSON.stringify(bodies)).toContain('"avatarHash":null');
    const text = JSON.stringify(bodies, (key, value: unknown) =>
      key === 'avatarHash' ? undefined : value,
    );
    expect(text).not.toMatch(/argon2|password|secret|hash|bootstrap|blob/i);
  });
});
