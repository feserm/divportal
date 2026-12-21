import { randomUUID } from 'node:crypto';
import { makeAuditEvent } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { useAudit } from '../test/harness.ts';

const audit = useAudit();
const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

describe('retention of the trail', () => {
  it('removes rows past their retention and leaves newer ones, the request log sooner than events', async () => {
    const s = await audit.start();
    const keep = {
      oldEvent: await makeAuditEvent(s.pool, { source: 'event', occurredAt: ago(400) }),
      midEvent: await makeAuditEvent(s.pool, { source: 'event', occurredAt: ago(100) }),
      midApi: await makeAuditEvent(s.pool, { source: 'api', occurredAt: ago(100) }),
      oldApi: await makeAuditEvent(s.pool, { source: 'api', occurredAt: ago(91) }),
      newApi: await makeAuditEvent(s.pool, { source: 'api', occurredAt: ago(1) }),
    };
    const report = await s.audit.retention.run();
    expect(report).toMatchObject({ deletedEvents: 1, deletedApi: 2 });
    const left = new Set((await s.rows()).map((r) => r.id));
    expect(left.has(keep.oldEvent.id)).toBe(false); // events: 365 days
    expect(left.has(keep.midEvent.id)).toBe(true);
    expect(left.has(keep.midApi.id)).toBe(false); // the request log: 90 days
    expect(left.has(keep.oldApi.id)).toBe(false);
    expect(left.has(keep.newApi.id)).toBe(true);
  });

  it('cuts the ip to a network prefix after 30 days, and changes nothing else about the row', async () => {
    const s = await audit.start();
    const v4 = await makeAuditEvent(s.pool, {
      ip: '203.0.113.77',
      occurredAt: ago(40),
      source: 'api',
    });
    const v6 = await makeAuditEvent(s.pool, {
      ip: '2001:db8:1234:5678:9abc::1',
      occurredAt: ago(40),
      source: 'api',
      body: { keep: 'me' },
    });
    const recent = await makeAuditEvent(s.pool, {
      ip: '203.0.113.78',
      occurredAt: ago(10),
      source: 'api',
    });
    const none = await makeAuditEvent(s.pool, { ip: null, occurredAt: ago(40), source: 'api' });

    const report = await s.audit.retention.run();
    expect(report.ipTruncated).toBe(2);
    const by = Object.fromEntries((await s.rows()).map((r) => [r.id, r]));
    expect(by[v4.id]!.ip).toBe('203.0.113.0/24');
    expect(by[v6.id]!.ip).toBe('2001:db8:1234::/48');
    expect(by[recent.id]!.ip).toBe('203.0.113.78');
    expect(by[none.id]!.ip).toBeNull();
    expect({ ...by[v6.id]!, ip: null }).toEqual({ ...v6, ip: null });

    // A second run has nothing to do: a cut address is not cut again.
    expect((await s.audit.retention.run()).ipTruncated).toBe(0);
  });
});

describe('the retention of the kernel tables, hosted here', () => {
  it('deletes delivered events past the retention and keeps what is pending or dead', async () => {
    const s = await audit.start();
    const old = new Date(Date.now() - 30 * DAY);
    const insertEvent = async (name: string, statuses: string[], at = old) => {
      const id = randomUUID();
      await s.pool.query(
        `insert into kernel_outbox (id, name, emitter, payload, occurred_at) values ($1, $2, 'test', '{}', $3)`,
        [id, name, at],
      );
      for (const [i, status] of statuses.entries()) {
        await s.pool.query(
          `insert into kernel_outbox_delivery (id, event_id, subscriber, status) values ($1, $2, $3, $4)`,
          [randomUUID(), id, `sub${i}`, status],
        );
      }
      return id;
    };
    const delivered = await insertEvent('t.delivered@1', ['delivered', 'delivered']);
    const noSubscribers = await insertEvent('t.nobody@1', []);
    const pending = await insertEvent('t.pending@1', ['delivered', 'pending']);
    const dead = await insertEvent('t.dead@1', ['dead']);
    const recent = await insertEvent('t.recent@1', ['delivered'], new Date());

    const report = await s.audit.retention.runOutbox();
    expect(report.deleted).toBeGreaterThanOrEqual(2);
    const left = new Set(
      (await s.pool.query<{ id: string }>('select id from kernel_outbox')).rows.map((r) => r.id),
    );
    expect(left.has(delivered)).toBe(false);
    expect(left.has(noSubscribers)).toBe(false);
    expect(left.has(pending)).toBe(true);
    expect(left.has(dead)).toBe(true);
    expect(left.has(recent)).toBe(true);
  });
});
