// The OIDC routes through the whole pipeline, on real Postgres, against a stub provider: starting
// a login, the callback, login CSRF, validation of what the provider sends, and what is kept secret.
import { makeAuthMethod, makeRoleAssignment, makeUser } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { LOGIN_COOKIE, PROVIDER, person, setCookieValue, useOidcApp } from './testing/oidc-flow.ts';

const { idp, startApp } = useOidcApp();

describe('POST /auth/oidc/{provider}/start', () => {
  it('returns the provider URL and sets a short-lived login cookie that is not the session cookie', async () => {
    const { post } = await startApp();
    const reply = await post(`/auth/oidc/${PROVIDER}/start`);
    expect(reply.status).toBe(200);
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    const url = new URL((reply.body as { authorizationUrl: string }).authorizationUrl);
    expect(url.origin).toBe(idp.issuer);
    for (const name of ['state', 'nonce', 'code_challenge'])
      expect(url.searchParams.get(name)).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');

    const line = reply.res.headers.getSetCookie().find((v) => v.startsWith(`${LOGIN_COOKIE}=`))!;
    expect(line).toMatch(/^__Host-oidc-login=[A-Za-z0-9_-]{43};/);
    expect(line).toContain('Max-Age=600');
    expect(line).toContain('Path=/');
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Secure');
    expect(line).toContain('SameSite=Lax');
    expect(line).not.toContain('Domain');
    expect(reply.setCookie).toBeUndefined(); // no session cookie
    expect(JSON.stringify(reply.body)).not.toContain(idp.clientSecret);
  });
});

describe('GET /auth/oidc/{provider}/callback', () => {
  it('signs a known active user in: 302 to the application root, a session cookie, the login cookie cleared', async () => {
    const { kernel, web, get } = await startApp();
    const user = await makeUser(kernel.pool, { username: 'carol' });
    await makeRoleAssignment(kernel.pool, user, 'user');
    await makeAuthMethod(kernel.pool, user, { provider: PROVIDER, subject: 'carol-sub' });

    const { reply } = await web.login({ ...person(), subject: 'carol-sub' });
    expect(reply.status).toBe(302);
    expect(reply.res.headers.get('location')).toBe('/');
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    expect(reply.res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(setCookieValue(reply, LOGIN_COOKIE)).toBe('');
    const line = reply.setCookie!;
    expect(line).toContain('HttpOnly');
    expect(line).toContain('Secure');
    expect(line).toContain('SameSite=Lax');

    const me = await get('/auth/me', { cookie: reply.cookie });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ user: { id: user.id, username: 'carol' } });
  });

  it('does not depend on the session cookie: a stale one is ignored, a good one is replaced', async () => {
    const { kernel, web, get, signedIn } = await startApp();
    const user = await makeUser(kernel.pool);
    await makeRoleAssignment(kernel.pool, user, 'user');
    await makeAuthMethod(kernel.pool, user, { provider: PROVIDER, subject: 's' });

    const stale = await web.login({ ...person(), subject: 's' }, { session: 'B'.repeat(43) });
    expect(stale.reply.status).toBe(302);

    const old = await signedIn('dave');
    const swapped = await web.login({ ...person(), subject: 's' }, { session: old.cookie });
    expect(swapped.reply.status).toBe(302);
    expect(swapped.reply.cookie).toBeTruthy();
    expect((await get('/auth/me', { cookie: old.cookie })).status).toBe(401); // the old session ended
    expect((await get('/auth/me', { cookie: swapped.reply.cookie })).status).toBe(200);
  });

  describe('sends a browser that failed to the sign-in page with a fixed code (ADR-0029)', () => {
    const html = { headers: { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' } };
    const location = (reply: { res: Response }) => reply.res.headers.get('location');

    it('uses state-invalid for an old or foreign link, and provider-denied without ever repeating the provider’s text', async () => {
      const { web } = await startApp();
      const forged = await web.provider(await web.start(), person());
      const foreign = await web.callback(forged, undefined, html);
      expect(foreign.status).toBe(302);
      expect(location(foreign)).toBe('/login?error=state-invalid');
      expect(foreign.setCookie).toBeUndefined();

      const started = await web.start();
      const back = await web.provider(started, person());
      const denied = await web.callback(
        {
          ...back,
          path: `/auth/oidc/${PROVIDER}/callback?state=${back.state}&error=access_denied&error_description=Secret+reason`,
        },
        started,
        html,
      );
      expect(denied.status).toBe(302);
      expect(location(denied)).toBe('/login?error=provider-denied');
      expect(JSON.stringify([...denied.res.headers])).not.toMatch(/Secret|access_denied/);
    });
  });
});

describe('nothing secret is logged or answered', () => {
  it('keeps the code, state, nonce, verifier, id_token, session id and client secret out of the log and every body [ASVS-10.1.1]', async () => {
    const { kernel, web, logText } = await startApp();
    const user = await makeUser(kernel.pool);
    await makeAuthMethod(kernel.pool, user, { provider: PROVIDER, subject: 'known-sub' });
    const who = { ...person(), subject: 'known-sub' };
    const seen: string[] = [];
    const secretsOf = async () => {
      const started = await web.start();
      const back = await web.provider(started, who);
      seen.push(
        started.loginCookie,
        back.state,
        back.code,
        new URL(started.authorizationUrl).searchParams.get('nonce')!,
      );
      return { started, back };
    };

    const bodies: unknown[] = [];
    // success, replay, wrong browser, a wrong nonce
    const a = await secretsOf();
    const signedIn = await web.callback(a.back, a.started);
    expect(signedIn.status).toBe(302);
    seen.push(signedIn.cookie!);
    bodies.push(signedIn.body);
    bodies.push((await web.callback(a.back, a.started)).body);
    const b = await secretsOf();
    bodies.push((await web.callback(b.back, undefined)).body);
    idp.faults = { nonce: 'bad-nonce-value' };
    try {
      const c = await secretsOf();
      bodies.push((await web.callback(c.back, c.started)).body);
    } finally {
      idp.faults = {};
    }

    const everything = logText() + JSON.stringify(bodies);
    expect(idp.accessTokens.length).toBeGreaterThan(0);
    for (const secret of [...seen, ...idp.accessTokens, idp.clientSecret, 'bad-nonce-value']) {
      expect(secret.length).toBeGreaterThan(5);
      expect(everything).not.toContain(secret);
    }
    expect(everything).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./); // no JWT
    // What the log does say is a reason code, so an operator can see why a login failed.
    expect(logText()).toContain('oidc login refused');
    expect(logText()).toContain('"reason":"nonce"');
    expect(logText()).toContain('"reason":"state-unknown"');
  });
});
