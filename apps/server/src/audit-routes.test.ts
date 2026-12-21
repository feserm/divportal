// core.audit through the whole pipeline on real Postgres and the real authoriser: what a route with
// `audit` leaves in the trail (including what was turned away), and what the trail never holds. The
// viewer and the CSV export are covered by the core-audit service tests.
import { randomUUID } from 'node:crypto';
import { createRoute, z } from '@divportal/contracts';
import { defineModule, KernelStartupError } from '@divportal/kernel';
import { tablesContaining } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();

const session = (who: { cookie: string; csrf: string }) => ({ cookie: who.cookie, csrf: who.csrf });
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** A module with a route that opts in to the body, and one that does not: the pipeline's contract in isolation. */
const echo = createRoute({
  method: 'post',
  path: '/fixture/echo/{id}',
  permission: 'fix.audit.use',
  audit: { body: true, redact: ['iban'] },
  request: { params: z.object({ id: z.string() }) },
  responses: { 200: { description: 'ok' } },
});
const quiet = createRoute({
  method: 'post',
  path: '/fixture/quiet',
  permission: 'fix.audit.use',
  audit: true,
  responses: { 200: { description: 'ok' } },
});
const unaudited = createRoute({
  method: 'post',
  path: '/fixture/unaudited',
  permission: 'fix.audit.use',
  responses: { 200: { description: 'ok' } },
});
const fixture = {
  id: 'fix.audit',
  manifest: defineModule({
    id: 'fix.audit',
    version: '1.0.0',
    permissions: { 'fix.audit.use': { description: 'use the fixture routes' } },
    routes: (r) => {
      r.internal(echo, ((c: { json: (b: unknown) => Response }) => c.json({ ok: true })) as never);
      r.internal(quiet, ((c: { json: (b: unknown) => Response }) => c.json({ ok: true })) as never);
      r.internal(unaudited, ((c: { json: (b: unknown) => Response }) =>
        c.json({ ok: true })) as never);
    },
  }),
};

const start = (options: Parameters<typeof app.start>[0] = {}) =>
  app.start({ tokenCacheTtlMs: 0, ...options });
type Started = Awaited<ReturnType<typeof start>>;
const withFixture = () => start({ extraModules: [fixture], permissions: ['fix.audit.use'] });

const dispatch = async (s: Started) => {
  while ((await s.kernel.dispatcher.dispatchOnce()) > 0) {
    // run until the outbox is quiet
  }
};
const trail = async (s: Started, where = 'true', params: unknown[] = []) =>
  (
    await s.kernel.pool.query(
      `select * from audit_event where ${where} order by occurred_at, id`,
      params,
    )
  ).rows as Record<string, unknown>[];

describe('a route with `audit` leaves an entry, also when it turned the caller away', () => {
  it('records a denied admin call as `denied`, with the caller and the route template', async () => {
    const s = await start();
    const plain = await s.signedIn('plain');
    const victim = randomUUID();
    const reply = await s.call('POST', `/users/${victim}/approve`, {
      ...session(plain),
      body: { role: 'admin' },
    });
    expect(reply.status).toBe(403);
    const [row] = await trail(s, "path = $1 and outcome = 'denied'", [
      '/api/internal/users/{id}/approve',
    ]);
    expect(row).toMatchObject({
      source: 'api',
      action: 'api.POST',
      outcome: 'denied',
      status: 403,
      actor_kind: 'user',
      user_id: plain.user.id,
      method: 'POST',
      subject_type: 'users',
      subject_id: victim,
      ip: '203.0.113.7',
    });
    expect(row!.request_id).toBe(reply.res.headers.get('x-request-id'));
    // Not the concrete URL, and the route opted in to the body, which was stored (the role, no secret).
    expect(row!.path).not.toContain(victim);
    expect(row!.body).toEqual({ role: 'admin' });
  });

  it('records the success, with the actor, once the response is formed', async () => {
    const s = await start();
    const root = await s.signedIn('root', { roles: ['admin'] });
    const alice = await s.signedIn('alice');
    const target = await s.signedIn('target');
    await s.call('POST', `/users/${target.user.id}/roles`, {
      ...session(root),
      body: { role: 'reviewer' },
    });
    const rows = await trail(s, "path = $1 and outcome = 'ok'", ['/api/internal/users/{id}/roles']);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 200,
      user_id: root.user.id,
      subject_id: target.user.id,
    });
    expect(alice).toBeDefined();
  });

  it('records a call made with a token as the token kind, with the token id and never the token', async () => {
    const s = await start();
    const root = await s.signedIn('root', { roles: ['admin'] });
    const made = await s.post('/tokens', {
      ...session(root),
      body: { name: 'for-audit', scopes: ['core.identity.role.assign', 'core.authz.role.assign'] },
    });
    const { id, token } = made.body as { id: string; token: string };
    const target = await s.signedIn('target');
    const reply = await s.call('POST', `/users/${target.user.id}/roles`, {
      headers: bearer(token),
      body: { role: 'reviewer' },
    });
    expect(reply.status).toBe(200);
    const [row] = await trail(s, "actor_kind = 'token'");
    expect(row).toMatchObject({ user_id: root.user.id, token_id: id, outcome: 'ok' });
    expect(JSON.stringify(await trail(s))).not.toContain(token);
  });

  it('takes the client address from the pipeline’s rule: a spoofed X-Forwarded-For is not stored', async () => {
    const s = await start();
    const plain = await s.signedIn('plain');
    await s.call('POST', `/users/${randomUUID()}/approve`, {
      ...session(plain),
      body: {},
      peer: '198.51.100.20',
      headers: { 'x-forwarded-for': '6.6.6.6' },
    });
    const [row] = await trail(s, "outcome = 'denied'");
    expect(row!.ip).toBe('198.51.100.20');
  });
});

describe('what a request leaves of its body and query', () => {
  const body = {
    name: 'ok',
    password: 'hunter2-hunter2',
    iban: 'DE89 3704 0044 0532 0130 00',
    nested: { deep: [{ token: 'tok-12345', keep: 'kept' }] },
  };

  it('stores a body and query only for the route that opted in, redacted at any depth, with the route’s own keys', async () => {
    const s = await withFixture();
    const u = await s.signedIn('someone');
    const id = randomUUID();
    const reply = await s.call('POST', `/fixture/echo/${id}?page=2&apikey=k-9876&token=t-5432`, {
      ...session(u),
      body,
    });
    expect(reply.status).toBe(200);
    const [row] = await trail(s, "path like '%fixture/echo%'");
    expect(row!.body).toEqual({
      name: 'ok',
      password: '[redacted]',
      iban: '[redacted]',
      nested: { deep: [{ token: '[redacted]', keep: 'kept' }] },
    });
    expect(row!.query).toEqual({ page: '2', apikey: '[redacted]', token: '[redacted]' });
    const text = JSON.stringify(row);
    for (const secret of ['hunter2', 'DE89', 'tok-12345', 'k-9876', 't-5432'])
      expect(text).not.toContain(secret);
    expect(row).toMatchObject({ subject_type: 'fixture', subject_id: id, truncated: false });
  });

  it('refuses to start a profile where a route under /auth/ asks to store its body', async () => {
    const login = createRoute({
      method: 'post',
      path: '/auth/fixture-login',
      permission: 'fix.auth.use',
      audit: { body: true },
      responses: { 200: { description: 'ok' } },
    });
    const bad = {
      id: 'fix.auth',
      manifest: defineModule({
        id: 'fix.auth',
        version: '1.0.0',
        permissions: { 'fix.auth.use': { description: 'x' } },
        routes: (r) => r.internal(login, (() => undefined) as never),
      }),
    };
    const error = await start({ extraModules: [bad] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KernelStartupError);
    expect((error as Error).message).toContain('Cannot register routes');
    expect((error as KernelStartupError).problems?.join(' ') ?? (error as Error).message).toContain(
      '/auth/',
    );
  });
});

describe('the trail never fails a request', () => {
  it('logs a write failure by request id and error code only, and the response is the same', async () => {
    const s = await start();
    const root = await s.signedIn('root', { roles: ['admin'] });
    const target = await s.signedIn('target');
    await s.kernel.pool.query('drop table audit_event cascade');
    const reply = await s.call('POST', `/users/${target.user.id}/roles`, {
      ...session(root),
      body: { role: 'reviewer' },
    });
    expect(reply.status).toBe(200);
    expect((await s.get('/auth/me', session(root))).status).toBe(200);
    const line = s
      .logText()
      .split('\n')
      .find((l) => l.includes('audit entry could not be written'))!;
    expect(line).toBeDefined();
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.requestId).toBe(reply.res.headers.get('x-request-id'));
    expect(parsed.code).toBe('42P01');
    expect(line).not.toContain('reviewer');
    expect(line).not.toContain(target.user.id);
  });
});

describe('no secret reaches the log, the trail, an event or a response', () => {
  it('[ASVS-V16.2.5] holds for a reset token, the SMTP password and the webhook secret', async () => {
    const s = await start({
      notificationSettings: {
        emailTransport: 'smtp',
        smtp: { host: '127.0.0.1', port: 1, tls: 'none', timeoutSeconds: 1, user: 'mailer' },
        webhook: { enabled: true, url: 'https://hooks.example.org/in' },
      },
    });
    const root = await s.signedIn('root', { roles: ['admin'] });
    const SMTP_PASSWORD = `smtp-pw-${randomUUID()}`;
    const WEBHOOK_SECRET = `hook-${randomUUID()}`;
    for (const [name, value] of [
      ['notifications.smtp.password', SMTP_PASSWORD],
      ['notifications.webhook.secret', WEBHOOK_SECRET],
    ] as const) {
      expect(
        (await s.call('PUT', `/secrets/${name}`, { ...session(root), body: { value } })).status,
      ).toBe(200);
    }
    await s.signedIn('alice', { email: 'alice@example.org' });
    await s.post('/auth/password-reset', { body: { email: 'alice@example.org' } });
    const resetMail = (await s.mail.of('identity.password-reset'))[0]!;
    const RESET_TOKEN = decodeURIComponent(/#token=([A-Za-z0-9_%-]+)/.exec(resetMail.text)![1]!);
    expect(RESET_TOKEN.length).toBeGreaterThan(20);
    await s.post('/auth/password-reset/confirm', {
      body: { token: RESET_TOKEN, password: 'brand new passphrase' },
    });
    // The settings that name the relay were saved through the API too (their body is stored).
    await s.call('PUT', '/settings/core.notifications', {
      ...session(root),
      body: { version: 0, values: { defaultLocale: 'de' } },
    });
    await dispatch(s);

    const everything = [
      JSON.stringify(await trail(s)),
      s.logText(),
      JSON.stringify((await s.kernel.pool.query('select * from kernel_outbox')).rows),
    ].join('\n');
    for (const [what, secret] of [
      ['the reset token', RESET_TOKEN],
      ['the SMTP password', SMTP_PASSWORD],
      ['the webhook secret', WEBHOOK_SECRET],
    ] as const) {
      expect(everything, what).not.toContain(secret);
    }
    // And in no table of the audit module at all.
    for (const secret of [RESET_TOKEN, SMTP_PASSWORD, WEBHOOK_SECRET]) {
      expect(await tablesContaining(s.kernel.pool, secret)).not.toContain('audit_event');
      expect(await tablesContaining(s.kernel.pool, secret)).not.toContain('kernel_outbox');
    }
    // The secret changes themselves are on the record: by name.
    const named = await trail(s, "action = 'settings.secret.changed@1'");
    expect(named.map((r) => r.subject_id).sort()).toEqual([
      'notifications.smtp.password',
      'notifications.webhook.secret',
    ]);
    // ... and the PUT of the value is a request entry without a body.
    const puts = await trail(s, "path = '/api/internal/secrets/{name}'");
    expect(puts).toHaveLength(2);
    expect(puts.every((r) => r.body === null)).toBe(true);
  });
});
