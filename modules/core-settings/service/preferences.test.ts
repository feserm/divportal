import { Forbidden, Unauthorized } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { breakOutbox, useSettings } from '../test/harness.ts';

const harness = useSettings();
const ANONYMOUS = { kind: 'anonymous' } as const;

async function setup(options: Parameters<typeof harness.start>[0] = {}) {
  const started = await harness.start(options);
  return {
    ...started,
    alice: await started.actorOf('user'),
    bob: await started.actorOf('user'),
    nobody: await started.actorOf(),
    service: started.settings.preferences,
  };
}

const preferenceEvents = async (pool: { query: (text: string) => Promise<{ rows: unknown[] }> }) =>
  (
    await pool.query(
      "select payload from kernel_outbox where name = 'settings.preference.changed@1' order by occurred_at, id",
    )
  ).rows.map((row) => (row as { payload: unknown }).payload);

describe('set and list', () => {
  it('stores a preference of the caller, validated by the schema the module registered', async () => {
    const { service, alice } = await setup();
    const stored = await service.set(alice, 'fix.widgets.theme', 'dark');
    expect(stored).toMatchObject({ key: 'fix.widgets.theme', value: 'dark' });
    await service.set(alice, 'fix.widgets.layout', { columns: 3 });
    expect(await service.list(alice)).toMatchObject([
      { key: 'fix.widgets.layout', value: { columns: 3 } },
      { key: 'fix.widgets.theme', value: 'dark' },
    ]);
  });

  it('keeps preferences apart: a caller sees and changes only their own', async () => {
    const { service, alice, bob } = await setup();
    await service.set(alice, 'fix.widgets.theme', 'dark');
    expect(await service.list(bob)).toEqual([]);
    await service.set(bob, 'fix.widgets.theme', 'light');
    await service.remove(bob, 'fix.widgets.theme');
    expect(await service.list(alice)).toMatchObject([{ value: 'dark' }]);
    expect(await service.list(bob)).toEqual([]);
  });
});

describe('remove', () => {
  it('returns to the default, also when nothing was stored, and emits only for a real removal', async () => {
    const { service, alice, kernel } = await setup();
    await service.set(alice, 'fix.widgets.theme', 'dark');
    await service.remove(alice, 'fix.widgets.theme');
    await service.remove(alice, 'fix.widgets.theme');
    expect(await service.list(alice)).toEqual([]);
    expect(await preferenceEvents(kernel.pool)).toEqual([
      { userId: alice.userId, key: 'fix.widgets.theme', removed: false },
      { userId: alice.userId, key: 'fix.widgets.theme', removed: true },
    ]);
  });
});

describe('permissions', () => {
  it('are denied to a user without them (403) and to anonymous (401), and store nothing', async () => {
    const { service, nobody, alice, kernel } = await setup();
    await service.set(alice, 'fix.widgets.theme', 'dark');
    await expect(service.list(nobody)).rejects.toBeInstanceOf(Forbidden);
    await expect(service.set(nobody, 'fix.widgets.theme', 'dark')).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(service.remove(nobody, 'fix.widgets.theme')).rejects.toBeInstanceOf(Forbidden);
    await expect(service.list(ANONYMOUS)).rejects.toBeInstanceOf(Unauthorized);
    await expect(service.set(ANONYMOUS, 'fix.widgets.theme', 'dark')).rejects.toBeInstanceOf(
      Unauthorized,
    );
    await expect(service.remove(ANONYMOUS, 'fix.widgets.theme')).rejects.toBeInstanceOf(
      Unauthorized,
    );
    expect((await kernel.pool.query('select 1 from settings_user_preference')).rows).toHaveLength(
      1,
    );
  });
});

describe('rollback', () => {
  it('stores nothing when the event cannot be written, and keeps the old value on a replace', async () => {
    const { service, alice, kernel } = await setup();
    await service.set(alice, 'fix.widgets.theme', 'dark');
    const restore = await breakOutbox(kernel.pool);
    await expect(service.set(alice, 'fix.widgets.theme', 'light')).rejects.toThrow();
    await expect(service.set(alice, 'fix.widgets.layout', { columns: 2 })).rejects.toThrow();
    await expect(service.remove(alice, 'fix.widgets.theme')).rejects.toThrow();
    await restore();
    expect(await service.list(alice)).toMatchObject([{ key: 'fix.widgets.theme', value: 'dark' }]);
  });
});

describe('getForUser (trusted code, no human caller)', () => {
  it('returns the stored value of another user, validated, and undefined when nothing is stored', async () => {
    const { service, alice, bob } = await setup();
    await service.set(alice, 'fix.widgets.theme', 'dark');
    expect(await service.getForUser(alice.userId, 'fix.widgets.theme')).toBe('dark');
    expect(await service.getForUser(bob.userId, 'fix.widgets.theme')).toBeUndefined();
  });
});

describe('setUserPreference (the public service, for the module that stores a document for the caller)', () => {
  it('stores the preference of the caller as PUT /preferences/{key} does, and takes no user id', async () => {
    const { settings, service, alice, bob } = await setup();
    await settings.setUserPreference(alice, 'fix.widgets.theme', 'dark');
    expect(await service.list(alice)).toMatchObject([{ key: 'fix.widgets.theme', value: 'dark' }]);
    expect(await settings.getUserPreference(alice.userId, 'fix.widgets.theme')).toBe('dark');
    expect(await service.list(bob)).toEqual([]);
  });
});
