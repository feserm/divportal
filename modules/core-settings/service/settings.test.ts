import { Conflict, Forbidden, Invalid, Unauthorized, type Actor } from '@divportal/contracts';
import { makeSetting } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { breakOutbox, useSettings } from '../test/harness.ts';
import { type SettingsInternals } from './settings.ts';

const harness = useSettings();
const ANONYMOUS = { kind: 'anonymous' } as const;

async function setup(options: Parameters<typeof harness.start>[0] = {}) {
  const started = await harness.start(options);
  return {
    ...started,
    admin: await started.actorOf('admin'),
    member: await started.actorOf('user'),
    nobody: await started.actorOf(),
    service: started.settings.settings,
  };
}

const events = async (pool: { query: (text: string) => Promise<{ rows: unknown[] }> }) =>
  (await pool.query("select name, payload from kernel_outbox where name = 'settings.changed@1'"))
    .rows as { name: string; payload: Record<string, unknown> }[];

const userIdOf = (actor: { kind: string; userId?: string }) => actor.userId;

describe('list and get', () => {
  it('lists every module that has settings, with defaults applied and version 0', async () => {
    const { service, admin } = await setup();
    const all = await service.list(admin);
    expect(all.map((entry) => entry.module)).toEqual(['core.settings', 'fix.widgets']);
    const widgets = all.find((entry) => entry.module === 'fix.widgets')!;
    expect(widgets).toMatchObject({
      version: 0,
      values: { limit: 3, label: 'plain', nested: { on: false } },
      updatedAt: null,
    });
  });

  it('shows what is stored, validated, and falls back per key for a stale one', async () => {
    const { service, admin, kernel } = await setup();
    await makeSetting(
      kernel.pool,
      'fix.widgets',
      { limit: 7, label: 12, gone: true },
      { version: 4 },
    );
    const view = await service.get(admin, 'fix.widgets');
    expect(view).toMatchObject({ version: 4, values: { limit: 7, label: 'plain' } });
  });

  const reads: [string, (s: SettingsInternals, actor: Actor) => Promise<unknown>][] = [
    ['list', (s, actor) => s.list(actor)],
    ['get', (s, actor) => s.get(actor, 'fix.widgets')],
    ['jsonSchema', (s, actor) => s.jsonSchema(actor, 'fix.widgets')],
  ];
  it.each(reads)(
    '%s is denied: 403 for a user without the permission, 401 for anonymous',
    async (_n, call) => {
      const { service, member, nobody } = await setup();
      await expect(call(service, member)).rejects.toBeInstanceOf(Forbidden);
      await expect(call(service, nobody)).rejects.toBeInstanceOf(Forbidden);
      await expect(call(service, ANONYMOUS)).rejects.toBeInstanceOf(Unauthorized);
    },
  );
});

describe('update', () => {
  it('stores validated settings, bumps the version and tells the module’s own port at once', async () => {
    const { service, admin, widgets } = await setup();
    expect(await widgets.settings()).toMatchObject({ limit: 3 });
    const saved = await service.update(admin, 'fix.widgets', {
      version: 0,
      values: { limit: 5, label: ' big ' },
    });
    expect(saved).toMatchObject({ version: 1, values: { limit: 5, label: 'big' } });
    expect(saved.updatedBy).toBe(admin.userId);
    expect(await widgets.settings()).toMatchObject({ limit: 5, label: 'big' });
    const again = await service.update(admin, 'fix.widgets', { version: 1, values: { limit: 6 } });
    expect(again.version).toBe(2);
  });

  it('emits settings.changed@1 with the module and the changed key names, never the values', async () => {
    const { service, admin, kernel } = await setup();
    await service.update(admin, 'fix.widgets', {
      version: 0,
      values: { limit: 5, label: 'hunter2-label' },
    });
    await service.update(admin, 'fix.widgets', {
      version: 1,
      values: { limit: 5, label: 'other' },
    });
    const emitted = await events(kernel.pool);
    expect(emitted.map((e) => e.payload)).toEqual([
      { module: 'fix.widgets', keys: ['label', 'limit'], version: 1, actorId: userIdOf(admin) },
      { module: 'fix.widgets', keys: ['label'], version: 2, actorId: userIdOf(admin) },
    ]);
    expect(JSON.stringify(emitted)).not.toContain('hunter2-label');
  });

  it.each([
    ['a value out of range', { limit: 99 }, 'values.limit'],
    ['a nested error', { nested: { on: 'yes' } }, 'values.nested.on'],
  ])('rejects %s with 422 and the failing field, and stores nothing', async (_n, values, path) => {
    const { service, admin, kernel } = await setup();
    const failure = await service
      .update(admin, 'fix.widgets', { version: 0, values })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Invalid);
    expect((failure as Invalid).errors?.map((e) => e.path)).toContain(path);
    expect((await kernel.pool.query('select 1 from settings_setting')).rows).toEqual([]);
  });

  it('answers 409 for a stale version and changes nothing', async () => {
    const { service, admin } = await setup();
    await service.update(admin, 'fix.widgets', { version: 0, values: { limit: 5 } });
    for (const version of [0, 2]) {
      await expect(
        service.update(admin, 'fix.widgets', { version, values: { limit: 6 } }),
      ).rejects.toBeInstanceOf(Conflict);
    }
    expect((await service.get(admin, 'fix.widgets')).values).toMatchObject({ limit: 5 });
  });

  it('lets exactly one of two writers with the same version win, also for the first save', async () => {
    const { service, admin } = await setup();
    for (const version of [0, 1]) {
      const results = await Promise.allSettled([
        service.update(admin, 'fix.widgets', { version, values: { limit: 4 + version } }),
        service.update(admin, 'fix.widgets', { version, values: { limit: 8 } }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason).toBeInstanceOf(Conflict);
    }
  });

  it('is denied without core.settings.write (403) and for anonymous (401), and stores nothing', async () => {
    const { service, member, nobody, kernel } = await setup();
    const input = { version: 0, values: { limit: 5 } };
    await expect(service.update(member, 'fix.widgets', input)).rejects.toBeInstanceOf(Forbidden);
    await expect(service.update(nobody, 'fix.widgets', input)).rejects.toBeInstanceOf(Forbidden);
    await expect(service.update(ANONYMOUS, 'fix.widgets', input)).rejects.toBeInstanceOf(
      Unauthorized,
    );
    expect((await kernel.pool.query('select 1 from settings_setting')).rows).toEqual([]);
  });

  it('rolls the row back together with the event when the event cannot be written', async () => {
    const { service, admin, kernel } = await setup();
    await service.update(admin, 'fix.widgets', { version: 0, values: { limit: 5 } });
    const restore = await breakOutbox(kernel.pool);
    await expect(
      service.update(admin, 'fix.widgets', { version: 1, values: { limit: 6 } }),
    ).rejects.toThrow();
    await expect(
      service.update(admin, 'core.settings', { version: 0, values: {} }),
    ).resolves.toBeDefined(); // no change, no event
    await restore();
    const view = await service.get(admin, 'fix.widgets');
    expect(view).toMatchObject({ version: 1, values: { limit: 5 } });
  });
});

describe('seed (trusted code, no human caller)', () => {
  it('stores the values when nothing is stored, tells the module at once and emits the event', async () => {
    const { service, admin, kernel } = await setup();
    expect(await service.seed('fix.widgets', { limit: 7 })).toBe('seeded');
    expect(await service.get(admin, 'fix.widgets')).toMatchObject({
      version: 1,
      values: { limit: 7 },
      updatedBy: null,
    });
    expect((await events(kernel.pool)).map((e) => e.payload)).toEqual([
      { module: 'fix.widgets', keys: ['limit'], version: 1, actorId: null }, // a seed has no human caller
    ]);
  });

  it('never overwrites what is stored, and emits nothing then', async () => {
    const { service, admin, kernel } = await setup();
    await service.update(admin, 'fix.widgets', { version: 0, values: { limit: 5 } });
    expect(await service.seed('fix.widgets', { limit: 9 })).toBe('kept');
    expect(await service.get(admin, 'fix.widgets')).toMatchObject({ values: { limit: 5 } });
    expect(await events(kernel.pool)).toHaveLength(1);
  });
});

describe('seedKey (trusted code, an upgrade step)', () => {
  it('creates the row with the one key when nothing is stored, and emits the event', async () => {
    const { service, admin, kernel } = await setup();
    expect(await service.seedKey('fix.widgets', 'limit', 7)).toBe('seeded');
    expect(await service.get(admin, 'fix.widgets')).toMatchObject({
      version: 1,
      values: { limit: 7 },
      updatedBy: null,
    });
    expect((await events(kernel.pool)).map((e) => e.payload)).toEqual([
      { module: 'fix.widgets', keys: ['limit'], version: 1, actorId: null },
    ]);
  });

  it('adds the key to a stored row and keeps the other stored keys', async () => {
    const { service, kernel } = await setup();
    await kernel.pool.query(
      `insert into settings_setting (module_id, value, version) values ('fix.widgets', '{"label": "kept"}', 4)`,
    );
    expect(await service.seedKey('fix.widgets', 'limit', 9)).toBe('seeded');
    const row = (
      await kernel.pool.query<{ value: unknown; version: number }>(
        `select value, version from settings_setting where module_id = 'fix.widgets'`,
      )
    ).rows[0];
    expect(row).toEqual({ value: { label: 'kept', limit: 9 }, version: 5 });
  });
});

describe('the cache', () => {
  it('reaches a second process within the TTL (two kernels over one database)', async () => {
    let nowB = 1_000;
    const a = await setup({ cacheTtlMs: 5_000 });
    const b = await setup({ databaseUrl: a.databaseUrl, cacheTtlMs: 5_000, now: () => nowB });
    expect(await b.widgets.settings()).toMatchObject({ limit: 3 }); // B has the old value cached
    await a.service.update(a.admin, 'fix.widgets', { version: 0, values: { limit: 8 } });
    expect(await a.widgets.settings()).toMatchObject({ limit: 8 }); // A at once
    expect(await b.widgets.settings()).toMatchObject({ limit: 3 }); // B inside the bound
    nowB += 5_000; // the TTL passes
    expect(await b.widgets.settings()).toMatchObject({ limit: 8 });
  });
});
