// Helpers that load the fixture modules the way the generated profile file loads real ones.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ModuleManifest, ModuleSource, Profile } from '@divportal/kernel';

export const MODULES_DIR = join(import.meta.dirname, 'modules');

/** Module id → package name, in place of the generated WORKSPACE_MODULES. */
export const FIXTURE_MODULE_PACKAGES: Record<string, string> = {
  'fixture.a': '@divportal/fixture-a',
  'fixture.b': '@divportal/fixture-b',
  'fixture.opt': '@divportal/fixture-opt',
  'fixture.cycle-x': '@divportal/fixture-cycle-x',
  'fixture.cycle-y': '@divportal/fixture-cycle-y',
  'fixture.missing': '@divportal/fixture-missing',
  'fixture.bad-prefix': '@divportal/fixture-bad-prefix',
  'fixture.foreign-contrib': '@divportal/fixture-foreign-contrib',
  'fixture.dup': '@divportal/fixture-dup',
  'fixture.dup.inner': '@divportal/fixture-dup-inner',
  'fixture.routes': '@divportal/fixture-routes',
  'example.notes': '@divportal/example-notes',
  'fixture.no-permission': '@divportal/fixture-no-permission',
};

/** Loads a fixture module by its directory name, for example `fixture-a`. */
export async function fixtureSource(directory: string): Promise<ModuleSource> {
  const dir = join(MODULES_DIR, directory);
  const packageJson = JSON.parse(
    await readFile(join(dir, 'package.json'), 'utf8'),
  ) as ModuleSource['packageJson'];
  const { default: manifest } = (await import(join(dir, 'module.ts'))) as {
    default: ModuleManifest;
  };
  return { manifest, packageJson };
}

export async function allFixtureSources(): Promise<ModuleSource[]> {
  const directories = Object.values(FIXTURE_MODULE_PACKAGES).map((name) =>
    name.replace('@divportal/', ''),
  );
  return Promise.all(directories.map(fixtureSource));
}

export async function fixtureProfile(name: string): Promise<Profile> {
  const { default: profile } = (await import(
    join(import.meta.dirname, 'profiles', `${name}.ts`)
  )) as {
    default: Profile;
  };
  return profile;
}
