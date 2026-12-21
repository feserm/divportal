// The kernel sink as core.audit implements it: what is stored of an entry, and what is not.
import { describe, expect, it } from 'vitest';
import { useAudit } from '../test/harness.ts';

const audit = useAudit();

const request = {
  action: 'api.POST',
  outcome: 'ok',
  source: 'api',
  surface: 'internal',
  actor: { kind: 'user', userId: 'u-1' },
  ip: '203.0.113.9',
  method: 'POST',
  path: '/api/internal/things/{id}',
  status: 200,
  requestId: 'req-1',
} as const;

// The entry type without importing it twice.
type Entry = Parameters<
  Awaited<ReturnType<ReturnType<typeof useAudit>['startShared']>>['audit']['store']['record']
>[0];
const entry = (over: Partial<Entry> = {}): Entry => ({ ...(request as unknown as Entry), ...over });

describe('what the sink stores', () => {
  it('stores a request entry as given, with the route template and no body', async () => {
    const s = await audit.startShared();
    const requestId = `req-${Math.random()}`;
    await s.audit.store.record(
      entry({ requestId, body: { password: 'hunter2' }, query: { token: 'abc' } }),
    );
    // The pipeline passes a body only for a route that opted in; the sink stores what it is given, redacted.
    const [row] = await s.rows('request_id = $1', [requestId]);
    expect(row).toMatchObject({
      source: 'api',
      action: 'api.POST',
      outcome: 'ok',
      actor_kind: 'user',
      user_id: 'u-1',
      ip: '203.0.113.9',
      method: 'POST',
      path: '/api/internal/things/{id}',
      status: 200,
      truncated: false,
    });
    expect(row!.body).toEqual({ password: '[redacted]' });
    expect(row!.query).toEqual({ token: '[redacted]' });
  });

  it('redacts nested and array bodies, the route list, and a secret in the query string', async () => {
    const s = await audit.startShared();
    const requestId = `req-${Math.random()}`;
    await s.audit.store.record(
      entry({
        requestId,
        redact: ['iban'],
        body: {
          user: { name: 'n', credentials: [{ password: 'p1' }, { apiKey: 'k1' }] },
          iban: 'DE89',
          note: 'kept',
        },
        query: { page: '1', apikey: 'k2', 'x-secret': 's3' },
      }),
    );
    const [row] = await s.rows('request_id = $1', [requestId]);
    expect(row!.body).toEqual({
      user: { name: 'n', credentials: [{ password: '[redacted]' }, { apiKey: '[redacted]' }] },
      iban: '[redacted]',
      note: 'kept',
    });
    expect(row!.query).toEqual({ page: '1', apikey: '[redacted]', 'x-secret': '[redacted]' });
    const text = JSON.stringify(row);
    for (const secret of ['p1', 'k1', 'k2', 's3', 'DE89']) expect(text).not.toContain(secret);
  });

  it('caps a large body at 8 KB, flags it, and keeps the redaction in the preview', async () => {
    const s = await audit.startShared();
    const requestId = `req-${Math.random()}`;
    await s.audit.store.record(
      entry({ requestId, body: { password: 'top-secret-pass', filler: 'x'.repeat(50_000) } }),
    );
    const { rows } = await s.pool.query<{ size: number; truncated: boolean; body: unknown }>(
      'select octet_length(body::text) as size, truncated, body from audit_event where request_id = $1',
      [requestId],
    );
    expect(rows[0]!.truncated).toBe(true);
    expect(rows[0]!.size).toBeLessThanOrEqual(8 * 1024 + 64); // jsonb text adds a few spaces
    expect(JSON.stringify(rows[0]!.body)).not.toContain('top-secret-pass');
    expect(rows[0]!.body).toMatchObject({ _truncated: true });
  });

  it('survives text Postgres refuses (NUL, lone surrogates) instead of losing the entry', async () => {
    const s = await audit.startShared();
    const requestId = `req-${Math.random()}`;
    await s.audit.store.record(
      entry({
        requestId,
        action: 'api.PO\u0000ST',
        path: '/api/internal/a\ud800b',
        body: { 'k\u0000ey': 'v\u0000al\ud800' },
      }),
    );
    const [row] = await s.rows('request_id = $1', [requestId]);
    expect(row).toBeDefined();
    expect(row!.action).toBe('api.PO�ST');
  });
});

describe('ctx.audit inside a transaction', () => {
  it('rolls back with the change: no row without its change, none for two entries of one transaction', async () => {
    const s = await audit.startShared();
    const subjectId = `rollback-${Math.random()}`;
    await expect(
      s.kernel.db.tx(async () => {
        for (const n of [1, 2]) {
          await s.kernel.audit({
            action: `thing.step${n}`,
            outcome: 'ok',
            actor: { kind: 'system' },
            subject: { type: 'thing', id: subjectId },
          });
        }
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect(await s.rows('subject_id = $1', [subjectId])).toHaveLength(0);
  });

  it('fails the call when the entry cannot be written, so the change does not happen without its trail', async () => {
    const s = await audit.startShared();
    await expect(
      s.kernel.audit({ action: 'x', outcome: 'bogus' as never, actor: { kind: 'system' } }),
    ).rejects.toThrow();
  });
});
