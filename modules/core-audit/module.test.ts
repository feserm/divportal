// A profile that has no audit at all still starts, and ctx.audit does nothing there.
import { describe, expect, it } from 'vitest';
import { useAudit } from './test/harness.ts';

const audit = useAudit();

describe('in a profile', () => {
  it('starts without core.audit: the sink does nothing and ctx.audit succeeds', async () => {
    const s = await audit.start({ withoutAudit: true });
    expect(s.kernel.profile.modules.map((m) => m.id)).not.toContain('core.audit');
    await expect(
      s.kernel.audit({ action: 'thing.done', outcome: 'ok', actor: { kind: 'system' } }),
    ).resolves.toBeUndefined();
    expect(s.kernel.routes.map((r) => r.route.path)).not.toContain('/audit');
    const { rows } = await s.pool.query<{ t: string | null }>(
      "select to_regclass('audit_event') as t",
    );
    expect(rows[0]!.t).toBeNull();
  });
});
