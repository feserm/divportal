// Migration 0002 (ADR-0018): `instanceName` and `mailFrom` moved from the settings of core.identity
// to the `branding` settings of core.settings. A database that stored them keeps them.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closePool,
  createLogger,
  createPool,
  runMigrations,
  type MigrationTarget,
} from '@divportal/kernel';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { useSettings } from './test/harness.ts';

const harness = useSettings();
const folder = join(import.meta.dirname, 'migrations');
const scratch: string[] = [];
const pools: ReturnType<typeof createPool>[] = [];
afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => closePool(pool)));
});
afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});

/** The migrations as 0.4.0-dev (sprint 3) left them: the real folder without 0001 and 0002. */
function migrationsBeforeBranding(): string {
  const dir = mkdtempSync(join(tmpdir(), 'settings-migrations-'));
  scratch.push(dir);
  cpSync(folder, dir, { recursive: true });
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
  // Later migrations (0003, DivPortal ADR-0003) touch other tables and run after the ones under test.
  expect(journal.entries.map((e) => e.tag)[2]).toBe('0002_branding_from_identity');
  journal.entries = journal.entries.slice(0, 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

const target = (migrations: string): MigrationTarget[] => [
  { id: 'core.settings', migrations, tablePrefix: 'settings_' },
];
const migrate = (pool: ReturnType<typeof createPool>, migrations: string) =>
  runMigrations(pool, target(migrations), createLogger({ level: 'silent' }));

async function database() {
  const url = await harness.server().createDatabase();
  const pool = createPool({ DATABASE_URL: url });
  pools.push(pool);
  await migrate(pool, migrationsBeforeBranding());
  return pool;
}
const stored = async (pool: ReturnType<typeof createPool>, moduleId: string) =>
  (
    await pool.query<{ value: Record<string, unknown>; version: number }>(
      'select value, version from settings_setting where module_id = $1',
      [moduleId],
    )
  ).rows[0];
const put = (pool: ReturnType<typeof createPool>, moduleId: string, value: unknown, version = 1) =>
  pool.query('insert into settings_setting (module_id, value, version) values ($1, $2, $3)', [
    moduleId,
    JSON.stringify(value),
    version,
  ]);

describe('migration 0002: branding from identity', () => {
  it('moves both keys, keeps the other identity settings, and bumps the versions', async () => {
    const pool = await database();
    await put(
      pool,
      'core.identity',
      {
        localAccounts: false,
        instanceName: 'Barley Explorer',
        mailFrom: 'registry@example.org',
      },
      3,
    );
    await migrate(pool, folder);
    expect(await stored(pool, 'core.identity')).toEqual({
      value: { localAccounts: false },
      version: 4,
    });
    expect(await stored(pool, 'core.settings')).toEqual({
      value: { branding: { instanceName: 'Barley Explorer', mailFrom: 'registry@example.org' } },
      version: 1,
    });
  });

  it('merges into the settings of core.settings, keeps their other keys, and lets a value already in branding win', async () => {
    const pool = await database();
    await put(pool, 'core.identity', { instanceName: 'Old', mailFrom: 'old@example.org' });
    await put(
      pool,
      'core.settings',
      {
        rateLimits: { default: { burst: 7, perMinute: 7 } },
        branding: { instanceName: 'New', contactEmail: 'help@example.org' },
      },
      5,
    );
    await migrate(pool, folder);
    expect(await stored(pool, 'core.settings')).toEqual({
      value: {
        rateLimits: { default: { burst: 7, perMinute: 7 } },
        branding: {
          instanceName: 'New',
          mailFrom: 'old@example.org',
          contactEmail: 'help@example.org',
        },
      },
      version: 6,
    });
  });
});
