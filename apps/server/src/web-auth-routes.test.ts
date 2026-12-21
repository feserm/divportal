// The two public routes the sign-in screens of M5 need: the providers a button may be drawn for, and
// whether the first-admin form has a use. Both answer anybody, so they say no more than a page shows.
import { describe, expect, it } from 'vitest';
import { PASSWORD, settingsWith, useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();

const provider = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  displayName: `Provider ${id}`,
  issuer: `https://idp-${id}.example.org`,
  clientId: `client-${id}`,
  ...extra,
});
const ICON = 'a'.repeat(64);

describe('GET /auth/oidc/providers', () => {
  it('lists the id, the display name and the icon hash of each provider, and nothing else', async () => {
    const { get } = await app.start({
      settings: settingsWith({
        oidcProviders: [provider('one', { iconHash: ICON }), provider('two')],
      }),
    });
    const reply = await get('/auth/oidc/providers'); // no session: the route is public
    expect(reply.status).toBe(200);
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({
      metadata: { currentPage: 0, pageSize: 20, totalCount: 2, totalPages: 1 },
      result: [
        { id: 'one', displayName: 'Provider one', iconHash: ICON },
        { id: 'two', displayName: 'Provider two' },
      ],
    });
    const text = JSON.stringify(reply.body);
    for (const secret of ['idp-one', 'client-one', 'issuer', 'clientId', 'scopes'])
      expect(text).not.toContain(secret);
  });
});

describe('GET /bootstrap/status', () => {
  it('is false once an administrator exists, and stays false', async () => {
    const { get, signedIn } = await app.start();
    await signedIn('boss', { roles: ['admin'] });
    expect((await get('/bootstrap/status')).body).toEqual({ needsFirstAdmin: false });
    expect((await get('/bootstrap/status')).body).toEqual({ needsFirstAdmin: false });
  });

  it('turns false when the first-run token is redeemed', async () => {
    const shown: string[] = [];
    const { get, post } = await app.start({ announce: (text) => shown.push(text) });
    const token = /sfr_[A-Za-z0-9_-]{43}/.exec(shown.join('\n'))![0];
    expect((await get('/bootstrap/status')).body).toEqual({ needsFirstAdmin: true });
    const made = await post('/bootstrap/first-admin', {
      body: { token, username: 'root', email: 'root@example.org', password: PASSWORD },
    });
    expect(made.status).toBe(201);
    expect((await get('/bootstrap/status')).body).toEqual({ needsFirstAdmin: false });
  });
});

describe('the problem type of a 403 at sign-in', () => {
  const credentials = { username: 'waiting', password: PASSWORD };

  it('is account-pending for an account that waits for approval, after the right password', async () => {
    const { post } = await app.start();
    await post('/auth/register', { body: { ...credentials, email: 'waiting@example.org' } });
    const reply = await post('/auth/login', { body: credentials });
    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ status: 403, type: 'account-pending' });
    // The wrong password gives the same refusal as an unknown name, never this one.
    const wrong = await post('/auth/login', {
      body: { ...credentials, password: 'not the password' },
    });
    expect(wrong.status).toBe(401);
    expect(JSON.stringify(wrong.body)).not.toContain('account-pending');
  });
});
