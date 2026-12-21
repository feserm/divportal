import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import explore, { ANALYSIS_MODULES } from './explore.ts';
import full from './full.ts';

const files = readdirSync(import.meta.dirname).filter(
  (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
);

const CORE = [
  'core.authz',
  'core.settings',
  'core.blob',
  'core.notifications',
  'core.identity',
  'core.audit',
  'core.ui-shell',
];

describe('profiles', () => {
  it('has the profiles of the plan: full and explore', () => {
    expect(files.sort()).toEqual(['explore.ts', 'full.ts']);
  });

  it.each(files)('%s exports a profile named after its file', async (file) => {
    const { default: profile } = (await import(`./${file}`)) as {
      default: { name: string; modules: unknown[] };
    };
    expect(profile.name).toBe(file.replace(/\.ts$/, ''));
    expect(Array.isArray(profile.modules)).toBe(true);
  });

  it('full starts with every core module, in dependency order', () => {
    expect(full.modules.slice(0, CORE.length)).toEqual(CORE);
  });
});

describe('explore', () => {
  it('is full without the analysis modules, in the same order', () => {
    expect(explore.modules).toEqual(full.modules.filter((id) => !ANALYSIS_MODULES.includes(id)));
    for (const id of ANALYSIS_MODULES) expect(explore.modules).not.toContain(id);
  });

  it('holds every core module', () => {
    for (const id of CORE) expect(explore.modules).toContain(id);
  });
});
