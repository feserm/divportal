// New accounts and linked identities through the OIDC routes: the first login of a new person,
// an address that belongs to a password account (mail confirmation, ADR 0026), and linking from the profile.
import { makeUser } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { PASSWORD } from './testing/identity-app.ts';
import { isProblem, person, useOidcApp } from './testing/oidc-flow.ts';

const { idp, startApp } = useOidcApp();
const count = async (
  kernel: { pool: { query: (sql: string) => Promise<{ rows: Record<string, unknown>[] }> } },
  table: string,
) => Number((await kernel.pool.query(`select count(*) from ${table}`)).rows[0]!.count);

describe('GET /auth/oidc/{provider}/callback for people DivPortal does not know yet', () => {
  it('answers 403 for a pending account (the first login of a new person) and sets no session cookie', async () => {
    const { kernel, web } = await startApp();
    const { reply } = await web.login(person());
    expect(reply.status).toBe(403);
    expect(isProblem(reply)).toBe(true);
    expect(reply.setCookie).toBeUndefined();
    expect(await count(kernel, 'identity_user')).toBe(1);
    expect(await count(kernel, 'identity_session')).toBe(0);
  });

  it('answers 302 to the sign-in page with a notice, signed in as nobody, for a verified address that belongs to a password account (ADR 0026)', async () => {
    const { kernel, web, post, mail } = await startApp();
    await post('/auth/register', {
      body: { username: 'erin', email: 'erin@example.org', password: PASSWORD },
    });
    const { reply } = await web.login({ ...person(), email: 'erin@example.org' });
    expect(reply.status).toBe(302);
    expect(reply.res.headers.get('location')).toBe('/login?notice=check-mail');
    expect(reply.setCookie).toBeUndefined();
    expect(await count(kernel, 'identity_auth_method')).toBe(1); // erin's password only
    expect(await count(kernel, 'identity_session')).toBe(0);
    expect((await mail.of('identity.oidc-link')).map((m) => m.to)).toEqual(['erin@example.org']);
  });
});

describe('POST /account/oidc-link/confirm', () => {
  const LINK = /#token=([A-Za-z0-9_%-]+)/;
  const asked = async (options: Parameters<typeof startApp>[0] = {}) => {
    const app = await startApp(options);
    const alice = await app.signedIn('alice', { email: 'alice@example.org' });
    await makeUser(app.kernel.pool, { email: 'x@example.org' }); // another account, unrelated
    const { reply } = await app.web.login({
      ...person(),
      email: 'alice@example.org',
      subject: 'asserted-sub',
    });
    expect(reply.status).toBe(302);
    const token = decodeURIComponent(
      LINK.exec((await app.mail.of('identity.oidc-link'))[0]!.text ?? '')![1]!,
    );
    return { ...app, alice, token };
  };
  const linkedTo = (kernel: { pool: { query: (sql: string) => Promise<{ rows: unknown[] }> } }) =>
    kernel.pool
      .query("select user_id from identity_auth_method where provider = 'stub'")
      .then((r) => r.rows);

  it('links the identity for the account holder, signed in, and names the provider [ASVS-6.8.1]', async () => {
    const { kernel, post, alice, token } = await asked();
    const reply = await post('/account/oidc-link/confirm', {
      body: { token },
      cookie: alice.cookie,
      csrf: alice.csrf,
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ provider: 'stub', name: 'Stub provider' });
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    expect(await linkedTo(kernel)).toEqual([{ user_id: alice.user.id }]);
    // Once only.
    const again = await post('/account/oidc-link/confirm', {
      body: { token },
      cookie: alice.cookie,
      csrf: alice.csrf,
    });
    expect(again.status).toBe(400);
    expect(isProblem(again)).toBe(true);
  });

  it("is a 400 for another account's session, a 401 for nobody, and links nothing", async () => {
    const { kernel, post, signedIn, token } = await asked();
    const bob = await signedIn('bobby', { email: 'bobby@example.org' });
    const other = await post('/account/oidc-link/confirm', {
      body: { token },
      cookie: bob.cookie,
      csrf: bob.csrf,
    });
    expect(other.status).toBe(400);
    expect((await post('/account/oidc-link/confirm', { body: { token } })).status).toBe(401);
    expect(await linkedTo(kernel)).toEqual([]);
  });

  it('answers 401 reauthentication-required for a session that signed in long ago, and spends nothing', async () => {
    const { kernel, post, alice, token } = await asked();
    await kernel.pool.query(
      "update identity_session set authenticated_at = now() - interval '1 hour'",
    );
    const reply = await post('/account/oidc-link/confirm', {
      body: { token },
      cookie: alice.cookie,
      csrf: alice.csrf,
    });
    expect(reply.status).toBe(401);
    expect((reply.body as { type?: string }).type).toMatch(/reauthentication-required$/);
    expect(await linkedTo(kernel)).toEqual([]);
  });
});

describe('nothing secret is kept in events or logs when accounts are made and linked', () => {
  it('says who and what in the events, never a subject, an address or a secret', async () => {
    const { kernel, web, logText, signedIn } = await startApp();
    const alice = await signedIn('alice');
    const who = person();
    const first = await web.start();
    const back = await web.provider(first, who);
    expect((await web.callback(back, first)).status).toBe(403); // a new, pending account
    const link = await web.start('link', { cookie: alice.cookie, csrf: alice.csrf });
    const linkBack = await web.provider(link, { ...person(), subject: 'linked-sub' });
    expect((await web.callback(linkBack, link)).status).toBe(302);

    const events = (await kernel.pool.query('select name, payload from kernel_outbox')).rows as {
      name: string;
      payload: unknown;
    }[];
    // The sign-in of `alice` (a password) is on the list since M12a sprint 5; the OIDC callbacks above made no session.
    expect(events.map((e) => e.name).sort()).toEqual([
      'identity.authMethod.linked@1',
      'identity.session.created@1',
      'identity.user.registered@1',
    ]);
    const dump = JSON.stringify(events) + logText();
    for (const secret of [
      who.subject,
      who.email,
      'linked-sub',
      idp.clientSecret,
      back.code,
      link.loginCookie,
    ]) {
      expect(dump).not.toContain(secret);
    }
  });
});
