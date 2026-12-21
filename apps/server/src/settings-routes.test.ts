// The settings, secrets and preferences routes through the whole pipeline, on real Postgres. The denied
// cases of every route are in defect-01.privilege-escalation.test.ts; this file is about what the routes
// never say (a stored secret is not in any response) and that saved rate limits take effect.
import { defineModule } from '@divportal/kernel';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { useIdentityApp, type Reply } from './testing/identity-app.ts';

const VALUE = 'stored-secret-VALUE-5c1d9e';

const preferences = {
  id: 'fix.ui',
  manifest: defineModule({
    id: 'fix.ui',
    version: '1.0.0',
    contributes: {
      'settings.userPreference': [
        { key: 'fix.ui.theme', description: 'Colour scheme', schema: z.enum(['light', 'dark']) },
      ],
    },
  }),
};

const app = useIdentityApp();
const start = () => app.start({ extraModules: [preferences] });
type Started = Awaited<ReturnType<typeof start>>;

const as = (who: { cookie: string; csrf: string }) => ({ cookie: who.cookie, csrf: who.csrf });
const admin = (s: Started) => s.signedIn('adminy', { roles: ['admin'] });
const problemOf = (reply: Reply) =>
  reply.body as { status: number; errors?: { in?: string; path: string; message: string }[] };

describe('GET /settings', () => {});

describe('GET and PUT /settings/{module}', () => {
  it('reads one module, saves it with the version it read, and shows the new version', async () => {
    const s = await start();
    const a = await admin(s);
    const before = await s.get('/settings/core.identity', as(a));
    expect(before.body).toMatchObject({ module: 'core.identity', version: 0 });
    const saved = await s.call('PUT', '/settings/core.identity', {
      ...as(a),
      body: { version: 0, values: { localAccounts: false } },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      version: 1,
      values: { localAccounts: false, approvalPolicy: 'manual' },
      updatedBy: a.user.id,
    });
    expect((await s.get('/settings/core.identity', as(a))).body).toMatchObject({ version: 1 });
  });

  it('answers 422 with the failing fields, never 500, for invalid settings', async () => {
    const s = await start();
    const a = await admin(s);
    const put = (values: unknown, version: unknown = 0) =>
      s.call('PUT', '/settings/core.identity', { ...as(a), body: { version, values } });
    const wrongType = await put({ localAccounts: 'yes' });
    expect(wrongType.status).toBe(422);
    expect(problemOf(wrongType).errors?.map((e) => e.path)).toContain('values.localAccounts');
    const nested = await put({ retention: { purgeBatch: 0 } });
    expect(problemOf(nested).errors?.map((e) => e.path)).toContain('values.retention.purgeBatch');
    const unknownKey = await put({ colour: 'red' });
    expect(unknownKey.status).toBe(422);
    const badProvider = await put({ oidcProviders: [{ id: 'x', issuer: 'http://evil.example' }] });
    expect(badProvider.status).toBe(422);
    for (const body of [
      { values: {} }, // no version
      { version: -1, values: {} },
      { version: 'one', values: {} },
      { version: 0 },
      { version: 0, values: [] },
      { version: 0, values: {}, extra: 1 },
    ]) {
      const reply = await s.call('PUT', '/settings/core.identity', { ...as(a), body });
      expect(reply.status, JSON.stringify(body)).toBe(422);
    }
    expect((await s.get('/settings/core.identity', as(a))).body).toMatchObject({ version: 0 });
  });
});

describe('the secrets routes', () => {
  it('stores a secret, lists its name, and never returns the value', async () => {
    const s = await start();
    const a = await admin(s);
    const put = await s.call('PUT', '/secrets/oidc.keycloak.client-secret', {
      ...as(a),
      body: { value: VALUE },
    });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ name: 'oidc.keycloak.client-secret', set: true });
    expect(put.res.headers.get('cache-control')).toBe('no-store');
    const list = await s.get('/secrets', as(a));
    expect(list.status).toBe(200);
    expect((list.body as { result: unknown[] }).result).toEqual([
      expect.objectContaining({ name: 'oidc.keycloak.client-secret', set: true }),
    ]);
    // The row is encrypted, and the stored secret is what the service gives to trusted code.
    expect(await s.settings.secrets.getSecret('oidc.keycloak.client-secret')).toBe(VALUE);
    const raw = await s.kernel.pool.query('select ciphertext from settings_secret');
    expect((raw.rows[0] as { ciphertext: Buffer }).ciphertext.includes(Buffer.from(VALUE))).toBe(
      false,
    );
  });
});

describe('secrets never leave: every response and the log', () => {
  it('holds no stored value and no key in anything the settings routes answered or logged', async () => {
    const s = await start();
    const a = await admin(s);
    const answers: Reply[] = [];
    const call = async (method: string, path: string, body?: unknown) => {
      const reply = await s.call(method, path, { ...as(a), body });
      answers.push(reply);
      return reply;
    };
    await call('PUT', '/secrets/oidc.keycloak.client-secret', { value: VALUE });
    await call('PUT', '/secrets/oidc.other.client-secret', { value: `${VALUE}-2` });
    await call('PUT', '/secrets/Bad.Name', { value: VALUE }); // 422
    await call('PUT', '/secrets/a.b', { value: '' }); // 422
    await call('GET', '/secrets');
    await call('GET', '/secrets?page=3');
    await call('GET', '/settings');
    await call('GET', '/settings/core.identity');
    await call('GET', '/settings/core.identity/schema');
    await call('GET', '/settings/nope');
    await call('PUT', '/settings/core.identity', { version: 0, values: { localAccounts: true } });
    await call('PUT', '/settings/core.identity', { version: 0, values: { localAccounts: false } }); // 409
    await call('DELETE', '/secrets/oidc.other.client-secret');
    await call('DELETE', '/secrets/oidc.other.client-secret'); // 404
    // Denied callers get no value either.
    const plain = await s.signedIn('plainy');
    for (const [method, path] of [
      ['GET', '/secrets'],
      ['GET', '/settings'],
      ['PUT', '/secrets/oidc.keycloak.client-secret'],
    ] as const) {
      answers.push(
        await s.call(method, path, {
          ...as(plain),
          body: method === 'PUT' ? { value: 'whatever-attempt' } : undefined,
        }),
      );
    }
    answers.push(await s.call('GET', '/secrets'));

    expect(answers.length).toBeGreaterThan(15);
    const wire = answers
      .map((reply) => JSON.stringify(reply.body) + [...reply.res.headers].join(';'))
      .join('\n');
    expect(wire).not.toContain(VALUE);
    expect(wire).not.toContain(s.secretsKey);

    const log = s.logText();
    expect(log.length).toBeGreaterThan(0);
    expect(log).not.toContain(VALUE);
    expect(log).not.toContain('whatever-attempt');
    expect(log).not.toContain(s.secretsKey);
    expect(log).not.toContain('SECRETS_KEY');
    const events = JSON.stringify(
      (await s.kernel.pool.query('select payload from kernel_outbox')).rows,
    );
    expect(events).not.toContain(VALUE);
    expect(events).not.toContain(s.secretsKey);
  });
});

describe('the preferences routes', () => {
  it('keeps users apart: there is no way to name another user’s preferences', async () => {
    const s = await start();
    const alice = await s.signedIn('alice');
    const bob = await s.signedIn('bobby');
    await s.call('PUT', '/preferences/fix.ui.theme', { ...as(alice), body: { value: 'dark' } });
    expect(((await s.get('/preferences', as(bob))).body as { result: unknown[] }).result).toEqual(
      [],
    );
    await s.call('DELETE', '/preferences/fix.ui.theme', as(bob));
    expect(
      ((await s.get('/preferences', as(alice))).body as { result: unknown[] }).result,
    ).toHaveLength(1);
    // A user id in the body is refused (strict input): there is nothing to name another user with.
    const sneaky = await s.call('PUT', '/preferences/fix.ui.theme', {
      ...as(bob),
      body: { value: 'light', userId: alice.user.id },
    });
    expect(sneaky.status).toBe(422);
    const own = await s.call('PUT', '/preferences/fix.ui.theme', {
      ...as(bob),
      body: { value: 'light' },
    });
    expect(own.status).toBe(200);
    const rows = await s.kernel.pool.query<{ user_id: string; value: unknown }>(
      'select user_id, value from settings_user_preference order by value::text',
    );
    expect(rows.rows).toEqual([
      { user_id: alice.user.id, value: 'dark' },
      { user_id: bob.user.id, value: 'light' },
    ]);
  });
});

describe('the rate limits an administrator saves', () => {
  it('apply to the next requests, in the same process, and come from core.settings', async () => {
    const s = await app.start({ storedRateLimits: true });
    const a = await s.signedIn('adminy', { roles: ['admin'] });
    const saved = await s.call('PUT', '/settings/core.settings', {
      ...as(a),
      body: {
        version: 0,
        values: {
          rateLimits: {
            default: { burst: 2, perMinute: 0.1 },
            strict: { burst: 10, perMinute: 10 },
          },
        },
      },
    });
    expect(saved.status).toBe(200);
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await s.get('/settings', as(a))).status);
    expect(statuses[0]).toBe(200);
    expect(statuses).toContain(429);
  });
});
