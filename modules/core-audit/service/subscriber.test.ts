// The event subscriber: the trail records what the modules emit, with the right actor, once.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { makeUser } from '@divportal/testing';
import { useAudit } from '../test/harness.ts';

const audit = useAudit();

describe('the subscriber: one row per event, with the actor that caused it', () => {
  it('records a role change with the administrator as the actor', async () => {
    const s = await audit.startShared();
    const admin = await s.actor('admin');
    const target = await makeUser(s.pool);
    await s.authz.assignRole(admin, { userId: target.id, roleKey: 'reviewer' });
    await s.authz.removeRole(admin, { userId: target.id, roleKey: 'reviewer' });
    await s.dispatch();

    const rows = await s.rows('subject_id = $1 and source = $2', [target.id, 'event']);
    expect(rows.map((r) => r.action)).toEqual(['authz.role.assigned@1', 'authz.role.removed@1']);
    for (const row of rows) {
      expect(row).toMatchObject({
        source: 'event',
        outcome: 'ok',
        actor_kind: 'user',
        user_id: admin.userId,
        subject_type: 'user',
        subject_id: target.id,
        payload: { userId: target.id, roleKey: 'reviewer', actorId: admin.userId },
      });
      expect(row.event_id).not.toBeNull();
    }
  });

  it('records a settings change with the administrator as the actor, the keys and never the values', async () => {
    const s = await audit.startShared();
    const admin = await s.actor('admin');
    await s.settingsStore.settings.update(admin, 'core.notifications', {
      version: 0,
      values: { defaultLocale: 'de', maxAttempts: 5 },
    });
    await s.dispatch();
    const [row] = await s.rows('action = $1 and subject_id = $2', [
      'settings.changed@1',
      'core.notifications',
    ]);
    expect(row).toMatchObject({
      actor_kind: 'user',
      user_id: admin.userId,
      subject_type: 'settings',
      payload: { module: 'core.notifications', version: 1, actorId: admin.userId },
    });
    expect((row!.payload as { keys: string[] }).keys).toEqual(['defaultLocale', 'maxAttempts']);
    expect(JSON.stringify(row!.payload)).not.toContain('"de"');
  });

  it('records a secret change by name only, never the value', async () => {
    const s = await audit.startShared();
    const admin = await s.actor('admin');
    const value = `value-${randomUUID()}`;
    await s.settingsStore.secrets.set(admin, 'audit.test.secret', value);
    await s.settingsStore.secrets.remove(admin, 'audit.test.secret');
    await s.dispatch();
    const rows = await s.rows('subject_id = $1', ['audit.test.secret']);
    expect(rows.map((r) => (r.payload as { removed: boolean }).removed)).toEqual([false, true]);
    expect(rows[0]).toMatchObject({
      user_id: admin.userId,
      payload: { name: 'audit.test.secret' },
    });
    expect(JSON.stringify(rows)).not.toContain(value);
  });

  it('is idempotent: the same event delivered twice makes one row', async () => {
    const s = await audit.startShared();
    const event = {
      id: randomUUID(),
      name: 'settings.changed@1',
      payload: { module: 'core.audit', keys: ['x'], version: 9, actorId: null },
      occurredAt: new Date(),
    };
    await s.audit.store.recordEvent(event);
    await s.audit.store.recordEvent(event);
    expect(await s.rows('event_id = $1', [event.id])).toHaveLength(1);
  });

  it('keeps the client address of a sign-in in the ip column, which the retention cuts, and never in the payload [ASVS-6.3.1]', async () => {
    const s = await audit.startShared();
    const userId = randomUUID();
    const old = new Date(Date.now() - 40 * 86_400_000);
    await s.audit.store.recordEvent({
      id: randomUUID(),
      name: 'identity.session.created@1',
      payload: { userId, username: 'x', method: 'password', ip: '203.0.113.77' },
      occurredAt: old,
    });
    const [row] = await s.rows('subject_id = $1', [userId]);
    expect(row!.ip).toBe('203.0.113.77');
    expect(row!.payload).toEqual({ userId, method: 'password' });
    expect(JSON.stringify(row!.payload)).not.toContain('203.0.113');
    await s.audit.retention.run();
    const [cut] = await s.rows('subject_id = $1', [userId]);
    expect(cut!.ip).toBe('203.0.113.0/24');
  });
});

describe('the channels setting', () => {
  it('switches the admin channel off for ordinary events and never for the security-critical ones', async () => {
    const s = await audit.start({ auditSettings: { channels: { admin: false, api: true } } });
    const admin = await s.actor('admin');
    const target = await makeUser(s.pool);
    await s.authz.assignRole(admin, { userId: target.id, roleKey: 'reviewer' }); // critical: role
    await s.dispatch();
    // A vocabulary change is an ordinary administrative event.
    await s.audit.store.recordEvent({
      id: randomUUID(),
      name: 'settings.vocabulary.changed@1',
      payload: { vocabulary: 'stage', key: 'X', change: 'created', actorId: admin.userId },
      occurredAt: new Date(),
    });
    expect((await s.rows('action = $1', ['authz.role.assigned@1'])).length).toBeGreaterThan(0);
    expect(await s.rows('action = $1', ['settings.vocabulary.changed@1'])).toHaveLength(0);
  });
});
