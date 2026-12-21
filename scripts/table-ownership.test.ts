// Rule 3 of CLAUDE.md ("own your tables"): no source file and no migration of a module names a table
// that another module owns. Moved here from core.identity's bootstrap-migration test (Scorpion's
// ADR-0014 exception, migration 0006, was removed when DivPortal regenerated core.identity's
// migrations; DivPortal ADR-0002), so the list of exceptions is now empty.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '..');

/** Source files of a module that ship: not tests, not migrations, not build output. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      ['node_modules', 'dist', 'build', '.svelte-kit', 'migrations', '.git', 'coverage'].includes(
        entry.name,
      )
    ) {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sources(path, out);
    else if (/\.(ts|js|svelte|json)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

function migrationFiles(dir: string): string[] {
  // A module without tables has no migrations folder (core.ui-shell).
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => join(dir, file));
}

describe('table ownership', () => {
  it('no migration or source file of a module names a table of another module', () => {
    // Tables by module, from the schema files (`pgTable('name', ...)`).
    const modulesDir = join(repo, 'modules');
    const owner = new Map<string, string>();
    const moduleNames = readdirSync(modulesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    for (const name of moduleNames) {
      const schemaFile = join(modulesDir, name, 'db', 'schema.ts');
      if (!existsSync(schemaFile)) continue;
      const schema = readFileSync(schemaFile, 'utf8');
      for (const match of schema.matchAll(/pgTable\(\s*'([a-z0-9_]+)'/g))
        owner.set(match[1]!, name);
    }
    expect(owner.size).toBeGreaterThan(5);

    const offenders: string[] = [];
    for (const name of moduleNames) {
      const files = [
        ...sources(join(modulesDir, name)),
        ...migrationFiles(join(modulesDir, name, 'migrations')),
      ];
      for (const file of files) {
        const text = readFileSync(file, 'utf8');
        for (const [table, tableOwner] of owner) {
          if (tableOwner !== name && new RegExp(`\\b${table}\\b`).test(text)) {
            offenders.push(`${relative(repo, file)} names ${table} (${tableOwner})`);
          }
        }
      }
    }
    expect(offenders.sort()).toEqual([]);
  });
});
