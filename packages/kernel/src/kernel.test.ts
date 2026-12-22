import { startPostgres, type StartedPostgres } from '@divportal/testing';
import { Writable } from 'node:stream';
import { z } from 'zod';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  allFixtureSources,
  FIXTURE_MODULE_PACKAGES,
  fixtureProfile,
} from '../test/fixtures/index.ts';
import { loadConfig } from './config.ts';
import { KernelStartupError } from './errors.ts';
import { createKernel, type Kernel } from './kernel.ts';
import { createLogger } from './logger.ts';
import { defineModule, type ModuleManifest } from './manifest.ts';
import type { ModuleSource } from './resolve.ts';

let server: StartedPostgres;
const fixtureSources = await allFixtureSources();
const open: Kernel[] = [];

beforeAll(async () => {
  server = await startPostgres();
}, 120_000);
afterEach(async () => {
  await Promise.all(open.splice(0).map((kernel) => kernel.stop()));
});
afterAll(async () => {
  await server?.stop();
});

async function fixtureKernel(profileName: string): Promise<Kernel> {
  const kernel = createKernel({
    profile: await fixtureProfile(profileName),
    sources: fixtureSources,
    modulePackages: FIXTURE_MODULE_PACKAGES,
    config: loadConfig({ DATABASE_URL: await server.createDatabase() }),
    log: createLogger({ level: 'silent' }),
  });
  open.push(kernel);
  return kernel;
}

/** A kernel over inline modules; `requires` lists package dependencies per module id. */
async function inlineKernel(
  manifests: ModuleManifest[],
  requires: Record<string, string[]> = {},
): Promise<Kernel> {
  const modulePackages: Record<string, string> = {};
  const sources: ModuleSource[] = manifests.map((manifest) => {
    const name = `@divportal/${manifest.id.replaceAll('.', '-')}`;
    modulePackages[manifest.id] = name;
    return {
      manifest,
      packageJson: {
        name,
        dependencies: Object.fromEntries(
          (requires[manifest.id] ?? []).map((id) => [`@divportal/${id.replaceAll('.', '-')}`, '*']),
        ),
      },
    };
  });
  const kernel = createKernel({
    profile: { name: 'inline', modules: manifests.map((m) => m.id) },
    sources,
    modulePackages,
    config: loadConfig({ DATABASE_URL: await server.createDatabase() }),
    log: createLogger({ level: 'silent' }),
  });
  open.push(kernel);
  return kernel;
}

describe('start()', () => {
  it('builds the services of a and b, with b available to a through ctx.deps', async () => {
    const kernel = await fixtureKernel('ab');
    await kernel.start();
    expect([...kernel.services.keys()]).toEqual(['fixture.b', 'fixture.a']);
    expect((kernel.services.get('fixture.a') as { describe(): string }).describe()).toBe(
      'a+b+none',
    );
  });

  it('hands over an optional dependency when the profile includes it', async () => {
    const kernel = await fixtureKernel('ab-opt');
    await kernel.start();
    expect((kernel.services.get('fixture.a') as { describe(): string }).describe()).toBe('a+b+opt');
  });

  it('migrates before it builds services', async () => {
    const kernel = await fixtureKernel('ab');
    await kernel.start();
    expect(await kernel.pendingMigrations()).toEqual([]);
  });

  it('refuses a broken profile before anything is created, with the path in the message', () => {
    expect(() =>
      createKernel({
        profile: { name: 'fixture-missing', modules: ['fixture.missing'] },
        sources: fixtureSources,
        modulePackages: FIXTURE_MODULE_PACKAGES,
        config: loadConfig({ DATABASE_URL: 'postgres://x:y@127.0.0.1:1/z' }),
      }),
    ).toThrowError(/fixture\.missing → fixture\.b \(not in profile "fixture-missing"\)/);
  });
});

describe('ctx.settings', () => {
  const settings = z.strictObject({ flag: z.boolean().default(true) });
  const reader = () =>
    defineModule<unknown, never, never, z.output<typeof settings>>({
      id: 'reader',
      version: '1.0.0',
      settings,
      services: (ctx) => ({ read: () => ctx.settings.get() }),
    });
  const store = (value: unknown) =>
    defineModule({
      id: 'store',
      version: '1.0.0',
      contributes: { 'kernel.settingsStore': [{ read: () => Promise.resolve(value) }] },
    });
  const read = async (kernel: Kernel) => {
    await kernel.start();
    return (kernel.services.get('reader') as { read(): Promise<unknown> }).read();
  };

  it('yields the schema defaults when no module provides a store', async () => {
    expect(await read(await inlineKernel([reader()]))).toEqual({ flag: true });
  });

  it('yields the stored value of the module when a store is present', async () => {
    const kernel = await inlineKernel([store({ flag: false }), reader()]);
    expect(await read(kernel)).toEqual({ flag: false });
  });

  it('lets the server read a module’s settings, and refuses a module that is not loaded', async () => {
    const kernel = await inlineKernel([store({ flag: false }), reader()]);
    expect(await kernel.settingsOf('reader').get()).toEqual({ flag: false });
    expect(() => kernel.settingsOf('nobody')).toThrowError(/not in the profile/);
  });
});

describe('ctx.registry', () => {
  const widget = z.strictObject({ label: z.string() });

  it('gives a module the entries of a registry it depends on, validated, and frozen', async () => {
    let entries: readonly unknown[] = [];
    const kernel = await inlineKernel(
      [
        defineModule({ id: 'own', version: '1.0.0', registries: { 'own.widget': widget } }),
        defineModule({
          id: 'con',
          version: '1.0.0',
          contributes: { 'own.widget': [{ label: 'one' }] },
          services: (ctx) => {
            entries = ctx.registry('own.widget');
            return {};
          },
        }),
      ],
      { con: ['own'] },
    );
    await kernel.start();
    expect(entries).toEqual([{ label: 'one' }]);
    expect(Object.isFrozen(entries)).toBe(true);
  });

  it('refuses a registry of a module that is not a dependency, and an unknown registry', async () => {
    const kernel = await inlineKernel([
      defineModule({ id: 'own', version: '1.0.0', registries: { 'own.widget': widget } }),
      defineModule({ id: 'nosy', version: '1.0.0', services: (ctx) => ctx.registry('own.widget') }),
    ]);
    await expect(kernel.start()).rejects.toThrowError(
      /Module "nosy" cannot read registry "own.widget"/,
    );

    const other = await inlineKernel([
      defineModule({
        id: 'nosy',
        version: '1.0.0',
        services: (ctx) => ctx.registry('nothing.here'),
      }),
    ]);
    await expect(other.start()).rejects.toBeInstanceOf(KernelStartupError);
  });
});

describe('ctx', () => {
  it('carries db, config and a logger bound to the module', async () => {
    let ctxSeen: { moduleId: string; hasTx: boolean; profile: string; bound: unknown } | undefined;
    const kernel = await inlineKernel([
      defineModule({
        id: 'probe',
        version: '1.0.0',
        services: (ctx) => {
          ctxSeen = {
            moduleId: ctx.moduleId,
            hasTx: typeof ctx.db.tx === 'function',
            profile: ctx.config.PROFILE,
            bound: ctx.log.bindings(),
          };
          return {};
        },
      }),
    ]);
    await kernel.start();
    expect(ctxSeen).toEqual({
      moduleId: 'probe',
      hasTx: true,
      profile: 'full',
      bound: { module: 'probe' },
    });
  });
});

describe('consumerView', () => {
  it('gives each consumer its own view, with the id and brapi declaration the kernel knows', async () => {
    const seen: unknown[] = [];
    const provider = defineModule({
      id: 'provider',
      version: '1.0.0',
      services: () => ({ name: 'shared' }),
      consumerView: (service: { name: string }, consumer) => {
        seen.push(consumer);
        return { name: service.name, for: consumer.id };
      },
    });
    const consumer = (id: string) =>
      defineModule({
        id,
        version: '1.0.0',
        brapi: { requires: [{ service: 'studies', method: 'GET' }] },
        services: (ctx) => {
          const deps = ctx.deps as Record<string, { for: string }>;
          return { first: deps.provider, second: deps.provider };
        },
      });
    const kernel = await inlineKernel([provider, consumer('one'), consumer('two')], {
      one: ['provider'],
      two: ['provider'],
    });
    await kernel.start();
    const one = kernel.services.get('one') as { first: { for: string }; second: unknown };
    const two = kernel.services.get('two') as { first: { for: string } };
    expect(one.first).toEqual({ name: 'shared', for: 'one' });
    expect(one.second).toBe(one.first); // built once per consumer
    expect(two.first.for).toBe('two');
    expect(kernel.services.get('provider')).toEqual({ name: 'shared' });
    expect(seen).toEqual([
      { id: 'one', brapi: { requires: [{ service: 'studies', method: 'GET' }] } },
      { id: 'two', brapi: { requires: [{ service: 'studies', method: 'GET' }] } },
    ]);
  });
});

describe('module commands', () => {
  const io = () => {
    const out: string[] = [];
    return {
      out,
      io: {
        out: (text: string) => void out.push(text),
        err: (text: string) => void out.push(`err: ${text}`),
        readSecret: () => Promise.resolve('hunter2'),
      },
    };
  };

  async function inline(manifest: ModuleManifest): Promise<Kernel> {
    const kernel = createKernel({
      profile: { name: 'inline', modules: [manifest.id] as never },
      sources: [{ manifest, packageJson: { name: `@divportal/${manifest.id}`, dependencies: {} } }],
      modulePackages: { [manifest.id]: `@divportal/${manifest.id}` },
      config: loadConfig({ DATABASE_URL: await server.createDatabase() }),
      log: createLogger({ level: 'silent' }),
    });
    open.push(kernel);
    return kernel;
  }

  it('lists the commands without touching the database, and runs one with the services built, no routes and no system.ready', async () => {
    const ready = vi.fn();
    const seen: unknown[] = [];
    const kernel = await inline(
      defineModule<{ greet: () => string }>({
        id: 'tool',
        version: '1.0.0',
        services: () => ({ greet: () => 'hello' }),
        routes: () => seen.push('routes registered'),
        events: { on: { 'system.ready': ready } },
        commands: [
          {
            name: 'greet',
            description: 'Say hello',
            usage: 'greet <name>',
            run: (args, cliIo, ctx) => {
              cliIo.out(`${args.join(' ')} ${ctx.moduleId}`);
              return Promise.resolve(3);
            },
          },
        ],
      }),
    );
    expect(kernel.commands).toEqual([
      { module: 'tool', name: 'greet', description: 'Say hello', usage: 'greet <name>' },
    ]);

    const { out, io: cliIo } = io();
    expect(await kernel.runCommand('greet', ['to', 'you'], cliIo)).toBe(3);
    expect(out).toEqual(['to you tool']);
    expect(ready).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
    // The database was migrated for it.
    expect((await kernel.pool.query(`select 1 from kernel_outbox`)).rows).toEqual([]);
  });

  it('buildServices() refuses pending migrations, then builds the services with no routes, no system.ready and no write', async () => {
    const ready = vi.fn();
    const seen: unknown[] = [];
    const manifest = defineModule<{ greet: () => string }>({
      id: 'tool',
      version: '1.0.0',
      services: () => ({ greet: () => 'hello' }),
      routes: () => seen.push('routes registered'),
      events: { on: { 'system.ready': ready } },
    });
    const kernel = await inline(manifest);
    // A fresh database: the kernel's own migrations are pending, and nothing is migrated for it.
    await expect(kernel.buildServices()).rejects.toThrow(/Migrations are pending/);
    const { rows } = await kernel.pool.query<{ t: string | null }>(
      `select to_regclass('kernel_outbox') as t`,
    );
    expect(rows[0]?.t).toBeNull();
    expect(kernel.services.size).toBe(0);

    await kernel.migrate();
    await kernel.buildServices();
    expect((kernel.services.get('tool') as { greet(): string }).greet()).toBe('hello');
    expect(ready).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
    expect(kernel.routes).toEqual([]);
    expect((await kernel.pool.query(`select 1 from kernel_outbox`)).rows).toEqual([]);
  });
});

describe('the database pool', () => {
  it('logs a lost idle connection with its code only, never the client and its password', async () => {
    const lines: string[] = [];
    const kernel = createKernel({
      profile: await fixtureProfile('ab'),
      sources: fixtureSources,
      modulePackages: FIXTURE_MODULE_PACKAGES,
      config: loadConfig({ DATABASE_URL: await server.createDatabase() }),
      log: createLogger({
        level: 'warn',
        destination: new Writable({
          write(chunk: Buffer, _encoding, callback) {
            lines.push(chunk.toString());
            callback();
          },
        }),
      }),
    });
    open.push(kernel);
    const [idle, other] = await Promise.all([kernel.pool.connect(), kernel.pool.connect()]);
    const pid = (await idle.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid;
    idle.release();
    await other.query('select pg_terminate_backend($1)', [pid]);
    other.release();
    await expect.poll(() => lines.length).toBe(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      code: '57P01',
      msg: 'an idle database connection was lost',
    });
    expect(lines[0]).not.toContain('password');
    expect(lines[0]).not.toContain('connectionParameters');
  });
});
