// The sign-ins on the audit trail through the whole pipeline, with the real audit module (M12a sprint 5, ASVS 6.3.1; ADR 0026): a
// successful sign-in is an entry of the person who signed in, the failed ones of a name in a window are one anonymous entry with a count,
// an administrator reads them, and a plain user does not. The throttle still answers as it did: no lockout.
import { describe, expect, it } from 'vitest';
import { PASSWORD, useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();
type Started = Awaited<ReturnType<typeof app.start>>;

const dispatch = async (s: Started) => {
  while ((await s.kernel.dispatcher.dispatchOnce()) > 0) {
    // run until the outbox is quiet
  }
};
/** The failed windows of this run are closed a day later; the job does the same every five minutes. */
const closeWindows = async (s: Started) => {
  const identity = s.kernel.services.get('core.identity') as {
    loginFailures: { flush(now: Date): Promise<{ windows: number; failures: number }> };
  };
  return identity.loginFailures.flush(new Date(Date.now() + 48 * 3600 * 1000));
};
const entries = async (s: Started, action: string) =>
  (
    await s.kernel.pool.query(
      'select * from audit_event where action = $1 order by occurred_at, id',
      [action],
    )
  ).rows as Record<string, unknown>[];

describe('[ASVS-6.3.1] sign-ins on the audit trail', () => {
  it('shows a successful sign-in with the person as the actor, and no session id', async () => {
    const s = await app.start();
    const ann = await s.signedIn('ann-signin');
    await dispatch(s);
    const rows = await entries(s, 'identity.session.created@1');
    const mine = rows.filter((row) => row.user_id === ann.user.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      actor_kind: 'user',
      outcome: 'ok',
      source: 'event',
      subject_type: 'user',
      subject_id: ann.user.id,
    });
    expect(JSON.stringify(mine[0])).not.toContain(ann.cookie.split('=')[1]!);
    const sessionRows = await s.kernel.pool.query<{ id: string }>(
      'select id from identity_session',
    );
    for (const { id } of sessionRows.rows) expect(JSON.stringify(mine[0])).not.toContain(id);
  });

  it('keeps the client address in the ip column of the sign-in entry and never in its payload', async () => {
    const s = await app.start();
    const ann = await s.signedIn('ann-address');
    await dispatch(s);
    const [row] = (await entries(s, 'identity.session.created@1')).filter(
      (entry) => entry.user_id === ann.user.id,
    );
    expect(row!.ip).toBe('203.0.113.7');
    expect(JSON.stringify(row!.payload)).not.toContain('203.0.113');
    expect(row!.payload).toEqual({ userId: ann.user.id, method: 'password' });
  });

  it('shows the failures of one name as one anonymous entry with a count, however many attempts, and still locks nobody out', async () => {
    const s = await app.start();
    const ann = await s.signedIn('ann-failing');
    for (let i = 0; i < 30; i++) {
      const reply = await s.post('/auth/login', {
        body: { username: 'ann-failing', password: 'wrong' },
      });
      // 401 until the throttle slows the name, then 429: the answers of ADR 0026, unchanged
      expect([401, 429]).toContain(reply.status);
    }
    expect((await closeWindows(s)).failures).toBeGreaterThanOrEqual(1);
    await dispatch(s);
    const rows = await entries(s, 'identity.login.failed@1');
    expect(rows.length).toBeLessThanOrEqual(2); // one per window the attempts fell into: a window rolls over at most once here
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const row of rows) {
      expect(row).toMatchObject({
        actor_kind: 'anonymous',
        user_id: null,
        subject_type: 'user',
        subject_id: ann.user.id,
        outcome: 'ok',
      });
      expect(JSON.stringify(row)).not.toMatch(/wrong|ann-failing/);
    }
    const counted = rows.reduce(
      (total, row) => total + Number((row.payload as { count: number }).count),
      0,
    );
    expect(counted).toBeGreaterThanOrEqual(5);
    expect(counted).toBeLessThanOrEqual(30);
    // No lockout: the right password still signs in once the block of the throttle has passed.
    await s.kernel.pool.query('delete from identity_login_throttle');
    expect(
      (await s.post('/auth/login', { body: { username: 'ann-failing', password: PASSWORD } }))
        .status,
    ).toBe(200);
  });
});
