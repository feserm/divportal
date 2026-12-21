import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { KernelStartupError } from './errors.ts';
import { defineModule, MODULE_ID, EVENT_NAME, validateManifest } from './manifest.ts';
import { defineProfile } from './profile.ts';

const valid = { id: 'brapi.germplasm', version: '1.0.0' };

function problemsOf(manifest: unknown): readonly string[] {
  try {
    validateManifest(manifest, 'test');
  } catch (error) {
    if (error instanceof KernelStartupError) return error.problems;
    throw error;
  }
  throw new Error('expected validation to fail');
}

describe('module and event names', () => {
  it.each(['', 'Brapi', '.brapi', '1brapi'])('rejects module id "%s"', (id) => {
    expect(MODULE_ID.test(id)).toBe(false);
  });
  it.each(['service.created', 'service.created@0', 'Service.created@1'])(
    'rejects event "%s"',
    (name) => {
      expect(EVENT_NAME.test(name)).toBe(false);
    },
  );
});

describe('validateManifest', () => {
  it('accepts a minimal manifest and a full one', () => {
    expect(validateManifest(valid, 'test')).toEqual(valid);
    const full = defineModule({
      ...valid,
      tablePrefix: 'brapi_germplasm_',
      permissions: {
        'brapi.germplasm.measurement.submit': { scope: 'service', description: 'Submit' },
      },
      settings: z.object({ maxRows: z.number().default(1000) }),
      schema: () => Promise.resolve({}),
      migrations: '/tmp/migrations',
      services: () => ({}),
      routes: () => {},
      jobs: [
        {
          name: 'brapi.germplasm.reminder',
          schedule: '0 6 5 * *',
          handler: async () => {},
          retry: { limit: 3, delaySeconds: 60 },
          timeoutSeconds: 300,
        },
      ],
      events: {
        emits: { 'measurement.recorded@1': z.object({ serviceId: z.string() }) },
        on: { 'system.ready': async () => {} },
      },
      registries: { 'ingestion.adapter': z.object({ id: z.string() }) },
      contributes: { 'ingestion.adapter': [{ id: 'csv' }] },
      ui: () => Promise.resolve({}),
    });
    expect(() => validateManifest(full, 'test')).not.toThrow();
  });

  const invalid: [string, unknown, string][] = [
    ['not an object', 'nope', 'expected object'],
    ['a bad id', { ...valid, id: 'Brapi Germplasm' }, 'id: must be dot-separated'],
    [
      'a dependsOn list (dependencies come from package.json)',
      { ...valid, dependsOn: ['a'] },
      'dependsOn',
    ],
    [
      'settings that are not a Zod schema',
      { ...valid, settings: { type: 'object' } },
      'settings: expected a Zod schema',
    ],
    ['a bad table prefix', { ...valid, tablePrefix: 'Brapi' }, 'tablePrefix'],
    [
      'an unprefixed permission',
      { ...valid, permissions: { 'measurement.submit': { description: 'x' } } },
      'must be prefixed with the module id',
    ],
    [
      'a permission of another module',
      { ...valid, permissions: { 'brapi.core.read': { description: 'x' } } },
      'must be prefixed with the module id',
    ],
    [
      'an unversioned emitted event',
      { ...valid, events: { emits: { 'measurement.recorded': z.object({}) } } },
      'must be versioned',
    ],
    [
      'an unprefixed job name',
      {
        ...valid,
        jobs: [
          {
            name: 'reminder',
            handler: async () => {},
            retry: { limit: 1, delaySeconds: 1 },
            timeoutSeconds: 1,
          },
        ],
      },
      'job "reminder" must be prefixed with the module id',
    ],
    [
      'a command that takes the name of a server command',
      { ...valid, commands: [{ name: 'start', description: 'x', run: async () => {} }] },
      'command "start" is a command of the server',
    ],
    [
      'the same job twice',
      {
        ...valid,
        jobs: [
          {
            name: 'brapi.germplasm.x',
            handler: async () => {},
            retry: { limit: 1, delaySeconds: 1 },
            timeoutSeconds: 1,
          },
          {
            name: 'brapi.germplasm.x',
            handler: async () => {},
            retry: { limit: 1, delaySeconds: 1 },
            timeoutSeconds: 1,
          },
        ],
      },
      'job "brapi.germplasm.x" is declared twice',
    ],
  ];

  it.each(invalid)('rejects %s', (_name, manifest, expected) => {
    expect(problemsOf(manifest).join('\n')).toContain(expected);
  });
});

describe('validateManifest: brapi (DivPortal ADR-0003)', () => {
  const studies = { service: 'studies', method: 'GET' } as const;
  const seasons = { service: 'seasons', method: 'GET' } as const;

  it('accepts required and optional calls, and a widget that names an optional call', () => {
    const manifest = {
      ...valid,
      brapi: { requires: [studies], optional: [seasons] },
      contributes: { 'ui.widget': [{ id: 'w', brapi: [seasons] }] },
    };
    expect(validateManifest(manifest, 'test')).toEqual(manifest);
  });

  it.each([
    ['a leading slash', { requires: [{ service: '/studies', method: 'GET' }] }, 'brapi.requires'],
    ['a version prefix', { requires: [{ service: 'brapi/v2/studies', method: 'GET' }] }, 'brapi'],
    ['a lower-case method', { requires: [{ service: 'studies', method: 'get' }] }, 'brapi'],
  ])('rejects %s', (_name, brapi, expected) => {
    expect(problemsOf({ ...valid, brapi }).join('\n')).toContain(expected);
  });

  it('rejects a call listed twice, and one both required and optional', () => {
    expect(problemsOf({ ...valid, brapi: { requires: [studies, studies] } })).toEqual([
      'brapi.requires: "GET studies" is listed twice',
    ]);
    expect(problemsOf({ ...valid, brapi: { requires: [studies], optional: [studies] } })).toEqual([
      'brapi: "GET studies" is both required and optional',
    ]);
  });

  it('rejects a contribution that names a call the module does not declare as optional', () => {
    const manifest = {
      ...valid,
      brapi: { requires: [studies] },
      contributes: { 'ui.widget': [{ id: 'w', brapi: [studies] }] },
    };
    expect(problemsOf(manifest)).toEqual([
      `ui.widget entry 0: "GET studies" is not in the module's brapi.optional`,
    ]);
  });
});

describe('defineProfile', () => {
  it('checks module ids against the workspace (an id that is no workspace module is an error)', () => {
    // @ts-expect-error 'brapi.nothing' is not a module in the workspace
    defineProfile({ name: 'x', modules: ['brapi.nothing'] });
  });
});
