# @divportal/kernel

> Copied from Scorpion at `d6ad9e3` and adapted ([DivPortal ADR-0002](../../docs/adr/0002-copy-kernel-and-core-modules.md)). A bare ADR number here means Scorpion's ADR, and milestone or sprint names (M3, M12a, …) are Scorpion's.

The kernel turns a list of modules into a running server: it reads their manifests, checks how they
fit together, migrates their tables, builds their services and wires their routes, events and
jobs. This guide is for people who write modules. Nothing in the kernel is specific to a feature;
what a module does is up to the module.

- [How start-up works](#how-start-up-works)
- [A module, start to finish](#a-module-start-to-finish) (a complete minimal module)
- [The manifest](#the-manifest)
- [Dependencies come from package.json](#dependencies-come-from-packagejson)
- [`ctx`: what a module receives](#ctx-what-a-module-receives)
- [Database and migrations](#database-and-migrations)
- [Events](#events)
- [Jobs](#jobs)
- [Registries](#registries)
- [CLI commands](#cli-commands)
- [Routes](#routes)
- [Profiles](#profiles)
- [Testing a module](#testing-a-module)
- [Start-up errors](#start-up-errors)

## How start-up works

`createKernel()` and `kernel.start()` run these steps in order:

1. **Resolve the profile.** The profile lists module ids. Each module's dependencies are derived from
   its `package.json`. The kernel puts the modules in dependency order and refuses to go on for a
   missing dependency or a cycle, naming the path: `brapi.germplasm → brapi.core (not in profile
"explore")`.
2. **Migrate.** Each module's Drizzle migrations run in dependency order, under one Postgres advisory
   lock, and the table-prefix rule is checked.
3. **Register** permissions, settings schemas, event schemas and registries.
4. **Validate contributions.** A module may contribute to a registry only if it owns the registry or
   depends on its owner, and every entry is checked against the registry's Zod schema.
5. **Build the services**, in dependency order, each with a `ctx` that reaches only its dependencies.
6. **Mount routes, subscribe event handlers**, and call the `system.ready` handlers. Jobs and the
   event dispatcher start with `kernel.startWorkers()` (in the web process when `WORKER_MODE=inline`,
   in `divportal worker` otherwise).

Steps 3 and 4 only read manifests, so `createKernel()` runs them first, before anything touches the
database. A broken manifest therefore never leaves a half-migrated database behind. For the same
reason the Drizzle schema of every module is checked against the table-prefix rule before step 2.

## A module, start to finish

A module is a workspace package under `modules/`. This one is complete: it has a table, a service,
two routes, an event with a handler, a scheduled job, a registry with contributions and a settings
schema. It is a real fixture (`test/fixtures/modules/example-notes`) that `src/guide-example.test.ts`
starts and exercises, and the same test checks that the code below is what is in the repository.

The package exports its manifest (`./module`), its public entry (`./public`) and its `package.json`.
Other modules may import `./public` only, and only if they declare the dependency.

`package.json`:

```json
{
  "name": "@divportal/example-notes",
  "version": "0.0.0",
  "license": "ISC",
  "private": true,
  "type": "module",
  "exports": {
    "./module": "./module.ts",
    "./public": "./public.ts",
    "./package.json": "./package.json"
  },
  "dependencies": {
    "@divportal/contracts": "workspace:*",
    "@divportal/kernel": "workspace:*",
    "drizzle-orm": "^0.45.4",
    "zod": "^4.6.7"
  }
}
```

`db/schema.ts` holds the Drizzle tables. Every table name starts with the module's prefix:

```ts
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Every table starts with the module's prefix: `example.notes` → `example_notes_`.
export const note = pgTable('example_notes_note', {
  id: uuid().primaryKey(),
  text: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
```

`public.ts` is the only file other modules import:

```ts
// The only file other modules may import. It holds the service interface and nothing else.
export interface Note {
  id: string;
  text: string;
}

export interface NotesService {
  add(text: string): Promise<string>;
  list(page: number, pageSize: number): Promise<{ notes: Note[]; total: number }>;
  /** The names of the export formats contributed to this module's registry. */
  formats(): string[];
  /** Queues the purge job now instead of waiting for its schedule. */
  purgeNow(): Promise<string>;
}

// Lets `ctx.deps['example.notes']` be typed in modules that depend on this one.
declare module '@divportal/kernel' {
  interface ModuleServices {
    'example.notes': NotesService;
  }
}
```

`module.ts` is the manifest. `defineModule<NotesService>` fixes the type of `services()`:

```ts
import {
  createRoute,
  listEnvelope,
  paginate,
  paginationQuery,
  z,
  type AppEnv,
  type RouteHandler,
} from '@divportal/contracts';
import { defineModule, ids } from '@divportal/kernel';
import { count, desc, lt, sql } from 'drizzle-orm';
import { note } from './db/schema.ts';
import type { NotesService } from './public.ts';

const noteSchema = z.object({ id: z.string(), text: z.string() });

const listNotes = createRoute({
  method: 'get',
  path: '/notes',
  permission: 'example.notes.read',
  request: { query: paginationQuery() },
  responses: {
    200: {
      description: 'A page of notes, newest first.',
      content: { 'application/json': { schema: listEnvelope(noteSchema) } },
    },
  },
});

const addNote = createRoute({
  method: 'post',
  path: '/notes',
  permission: 'example.notes.write',
  request: {
    body: {
      required: true,
      content: {
        'application/json': { schema: z.strictObject({ text: z.string().min(1).max(500) }) },
      },
    },
  },
  responses: {
    201: {
      description: 'The note was created.',
      content: { 'application/json': { schema: z.object({ id: z.string() }) } },
    },
  },
});

export default defineModule<NotesService>({
  id: 'example.notes',
  version: '1.0.0',

  permissions: {
    'example.notes.read': { description: 'Read notes' },
    'example.notes.write': { description: 'Add notes' },
  },

  // Validates this module's settings JSON. The settings store arrives with core.settings (M3).
  settings: z.object({ retentionDays: z.number().int().min(1).default(90) }),

  schema: () => import('./db/schema.ts'),
  migrations: new URL('./migrations', import.meta.url),

  // A registry other modules can contribute to (this one also contributes to its own).
  registries: { 'example.notes.format': z.strictObject({ name: z.string().min(1) }) },
  contributes: { 'example.notes.format': [{ name: 'markdown' }, { name: 'plain' }] },

  events: {
    emits: { 'note.created@1': z.strictObject({ noteId: z.string() }) },
    on: {
      // Handlers run at least once, so they must be safe to run twice.
      'note.created@1': (event, ctx) => {
        ctx.log.info({ eventId: event.id }, 'a note was created');
        return Promise.resolve();
      },
    },
  },

  jobs: [
    {
      name: 'example.notes.purge',
      schedule: '0 3 * * *', // every day at 03:00 UTC
      retry: { limit: 2, delaySeconds: 60, backoff: true },
      timeoutSeconds: 300,
      handler: async (_job, ctx) => {
        await ctx.db.delete(note).where(lt(note.createdAt, sql`now() - interval '90 days'`));
      },
    },
  ],

  services: (ctx) => ({
    // A write that emits an event runs in one transaction: both happen, or neither does.
    add: (text) =>
      ctx.db.tx(async (tx) => {
        const id = ids.uuidv7();
        await tx.insert(note).values({ id, text });
        await ctx.events.emit('note.created@1', { noteId: id });
        return id;
      }),
    list: async (page, pageSize) => {
      const notes = await ctx.db
        .select({ id: note.id, text: note.text })
        .from(note)
        .orderBy(desc(note.id))
        .limit(pageSize)
        .offset(page * pageSize);
      const [total] = await ctx.db.select({ value: count() }).from(note);
      return { notes, total: total?.value ?? 0 };
    },
    formats: () =>
      ctx.registry('example.notes.format').map((entry) => (entry as { name: string }).name),
    purgeNow: () => ctx.jobs.enqueue('example.notes.purge'),
  }),

  // Routes are thin: parse, call one service method, map the result.
  routes: (r) => {
    const notes = r.service<NotesService>();
    r.internal(listNotes, (async (c) => {
      const query = c.req.valid('query');
      const { notes: page, total } = await notes.list(query.page, query.pageSize);
      return c.json(paginate(query, total, page), 200);
    }) satisfies RouteHandler<typeof listNotes, AppEnv>);
    r.internal(addNote, (async (c) => {
      const id = await notes.add(c.req.valid('json').text);
      return c.json({ id }, 201);
    }) satisfies RouteHandler<typeof addNote, AppEnv>);
  },
});
```

The migration comes from `pnpm db:generate --filter @divportal/example-notes --name notes`, which runs
drizzle-kit on `db/schema.ts` and writes `migrations/`:

```sql
CREATE TABLE "example_notes_note" (
	"id" uuid PRIMARY KEY NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
```

To put the module in a deployment, list its id in a profile (`profiles/full.ts`) and run
`pnpm modules:sync` once, so that `defineProfile()` knows the id.

## The manifest

Every field is optional except `id` and `version`. The manifest is validated with Zod when the server
starts; a wrong field is reported with its name.

| Field            | What it is                                                                                                                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | Dotted id in lower-case kebab case: `brapi.germplasm`, `core.ui-shell`, `maturity`. The package is `@divportal/<id with dots as dashes>`; the loader checks the two match.                                                                                                                  |
| `version`        | Semantic version of the module.                                                                                                                                                                                                                                                             |
| `tablePrefix`    | Prefix of the module's tables, ending in `_`. Default: the id with dots and dashes as underscores plus `_` (`brapi.germplasm` → `brapi_germplasm_`). No prefix may start with another module's prefix, and `kernel_` is reserved.                                                           |
| `permissions`    | `{ [id]: { scope?, description } }`. Each id starts with the module's id and a dot: `example.notes.read`. Ids are unique across the profile, and an id that carries another module's id as its prefix is rejected.                                                                          |
| `brapi`          | `{ requires?, optional? }`: the BrAPI calls the module needs, as `{ service, method }` pairs spelled as `/serverinfo` spells them. See [Capability gating](#capability-gating).                                                                                                             |
| `settings`       | A Zod schema for the module's settings JSON. The kernel stores it and checks it at load; the settings store itself arrives with `core.settings` (M3).                                                                                                                                       |
| `schema`         | `() => import('./db/schema.ts')`: the Drizzle tables.                                                                                                                                                                                                                                       |
| `migrations`     | The folder with the Drizzle migrations: `new URL('./migrations', import.meta.url)` (or an absolute path).                                                                                                                                                                                   |
| `services(ctx)`  | Builds the module's service object (sync or async). Other modules get it as `ctx.deps['<id>']`.                                                                                                                                                                                             |
| `consumerView`   | `(service, consumer) => view`: what another module gets for `ctx.deps['<id>']` instead of the service itself, built once per consumer. `consumer` is `{ id, brapi }`, filled in by the kernel, so a module cannot claim another's declaration. `brapi.client` uses it (DivPortal ADR-0004). |
| `routes(r, ctx)` | Registers routes: `r.internal(route, handler)`, `r.public('v1', route, handler)`, and `r.service<T>()` for the module's own service.                                                                                                                                                        |
| `jobs`           | `{ name, schedule?, data?, handler, retry, timeoutSeconds }[]`. Names start with the module id.                                                                                                                                                                                             |
| `commands`       | `{ name, description, usage?, run(args, io, ctx) }[]`: commands of the `divportal` CLI. See [CLI commands](#cli-commands).                                                                                                                                                                  |
| `events`         | `{ emits: { 'name@1': ZodSchema }, on: { 'name@1': handler, 'system.ready': handler } }`.                                                                                                                                                                                                   |
| `registries`     | `{ [name]: ZodSchema }`: registries this module declares (the schema of one entry).                                                                                                                                                                                                         |
| `contributes`    | `{ [registry name]: entries[] }`: entries for registries of this module or of a dependency.                                                                                                                                                                                                 |
| `ui`             | `() => import('./ui')`. Stored only; the web shell uses it from M5.                                                                                                                                                                                                                         |

There is no `dependsOn` field; see the next section.

## Dependencies come from package.json

A module has **one** list of dependencies, the one in its `package.json` ([ADR-0002](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0002-dependencies-from-package-json.md)):

- **Required:** the `@divportal/*` _module_ packages (those under `modules/`) in `dependencies`.
- **Optional:** module packages in `peerDependencies` that `peerDependenciesMeta` marks
  `"optional": true`.

```json
"dependencies": { "@divportal/brapi-core": "workspace:*" },
"peerDependencies": { "@divportal/brapi-phenotyping": "workspace:*" },
"peerDependenciesMeta": { "@divportal/brapi-phenotyping": { "optional": true } }
```

The loader computes `dependsOn` and `optionalDependsOn` from these lists. The ESLint boundaries
rule uses the same function (`computeModuleDependencies()`), so what the linter lets you import is
what the loader wires. Consequences:

- You may import another module only as `@divportal/<name>/public`, and only if it is declared.
- The profile must list every module its modules need. The loader does not add dependencies.
- An optional dependency that is not in the profile is simply absent: `ctx.deps['brapi.phenotyping']` is
  `undefined`, and contributions or subscriptions that may belong to it are skipped, not errors.
- `devDependencies` do not count. A module that needs another one at run time declares it.

To type `ctx.deps`, name the dependencies as type arguments; their `public.ts` files augment
`ModuleServices`:

```ts
export default defineModule<MyService, 'brapi.core', 'brapi.phenotyping'>({
  id: 'brapi.germplasm',
  version: '1.0.0',
  services: (ctx) => {
    ctx.deps['brapi.core']; // BrapiCoreService
    ctx.deps['brapi.phenotyping']; // PhenotypingService | undefined
    return {};
  },
});
```

## `ctx`: what a module receives

| Member                      | What it gives you                                                                                                                                                                                                                                                                                         |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ctx.moduleId`              | The id of the module.                                                                                                                                                                                                                                                                                     |
| `ctx.db`                    | Drizzle over one shared `pg` pool. `ctx.db.tx(fn)` runs `fn(tx)` in one transaction.                                                                                                                                                                                                                      |
| `ctx.log`                   | A pino logger with `module` bound (and `jobId` inside a job). Secrets are redacted.                                                                                                                                                                                                                       |
| `ctx.config`                | The validated environment: `DATABASE_URL`, `PROFILE`, `PORT`, `BASE_PATH`, `LOG_LEVEL`, `WORKER_MODE`, `ORIGIN`, `TRUSTED_PROXIES`.                                                                                                                                                                       |
| `ctx.events`                | `emit(name, payload)` into the outbox.                                                                                                                                                                                                                                                                    |
| `ctx.jobs`                  | `enqueue(name, data?)`.                                                                                                                                                                                                                                                                                   |
| `ctx.audit`                 | `(entry) => Promise<void>`: one audit entry, in the caller's transaction; a no-op without `core.audit` ([below](#audit)).                                                                                                                                                                                 |
| `ctx.registry(name)`        | The validated entries of a registry of this module or of a dependency (frozen).                                                                                                                                                                                                                           |
| `ctx.registryEntries(name)` | The same entries as `ctx.registry(name)`, each as `{ module, value }` with the id of the module that contributed it, so an owner can hide the entries of a module that is not on.                                                                                                                         |
| `ctx.capabilities`          | `snapshot()`, `offers(call)`, `refresh()`: the BrAPI calls the server offers ([Capability gating](#capability-gating)).                                                                                                                                                                                   |
| `ctx.modules`               | `states()`, `state(id)`, `isOn(id)`: every loaded module with its state (`on`, `off`, `unavailable`) and the reasons ([Capability gating](#capability-gating)).                                                                                                                                           |
| `ctx.deps`                  | The public service objects of the declared dependencies.                                                                                                                                                                                                                                                  |
| `ctx.permissions`           | Every permission the loaded manifests declare (`id`, `module`, `scope`, `description`, `impliedBy`), read-only. `core.authz` validates against it.                                                                                                                                                        |
| `ctx.instance`              | `{ profile, version, modules }`: the profile name, the DivPortal version and the loaded modules (`id`, `displayName`, `version`, `kind`), read-only. No secret, no setting. The manifest's optional `displayName` is the module's name for people. `core.ui-shell` shows it on the About page (ADR-0045). |
| `ctx.settings`              | `get()`: the module's own settings, validated by its manifest `settings` schema, defaults applied ([below](#settings)).                                                                                                                                                                                   |
| `ctx.settingsSchemas`       | The `settings` schema of every loaded module that has one, by module id, read-only. `core.settings` validates writes against it.                                                                                                                                                                          |
| `ctx.routes()`              | The routes every loaded module registered, on both surfaces; empty until all `routes()` have returned, so call it from a handler. `public-api` builds its document from it (ADR-0037).                                                                                                                    |

`ctx.deps` reaches nothing else: asking for the id of a module that is not a declared dependency
throws (`Module "x" cannot reach "y"`), also for a dependency of a dependency. An absent optional
dependency reads as `undefined`. `ids.uuidv7()` makes primary keys that sort by creation time.

**Transactions.** Every write that touches more than one row runs in `ctx.db.tx()`. Query through the
`tx` argument, not through `ctx.db`, or the query runs outside the transaction. A `tx()` inside a
`tx()` becomes a savepoint: if the inner one throws and the outer catches it, only the inner part is
rolled back.

```ts
await ctx.db.tx(async (tx) => {
  await tx.insert(note).values({ id, text });
  await ctx.events.emit('note.created@1', { noteId: id }); // commits or rolls back with the insert
});
```

## Settings

A module declares a Zod schema in its manifest (`settings`) and reads its own validated, defaulted settings with
`ctx.settings.get()` ([ADR-0017](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0017-settings-port.md)). Type it with the fourth argument of
`defineModule`:

```ts
const settings = z.strictObject({ localAccounts: z.boolean().default(true) });

export default defineModule<Service, 'core.settings', never, z.output<typeof settings>>({
  id: 'core.identity',
  settings,
  services: (ctx) => ({
    async mayRegister() {
      return (await ctx.settings.get()).localAccounts; // typed, never undefined
    },
  }),
});
```

- **Where the values come from.** The registry `kernel.settingsStore` takes one entry, `{ read(moduleId) }`, which
  `core.settings` contributes: it returns the stored JSON of a module (cached for 5 seconds, emptied in the process that
  writes). The kernel parses it with the module's schema on every `get()`. **Without a store in the profile, `get()`
  yields the schema's defaults**, so a profile without `core.settings` keeps working. A module with no `settings` schema
  gets `{}`.
- **A stored key the schema now rejects** (a type it no longer accepts, a key it removed) is dropped and falls back to its
  default; the other keys keep their stored values and a warning names the keys (never the values). `get()` throws only
  when a required setting without a default was never stored.
- **Bound.** A change reaches another process when its cache entry expires (5 seconds), the bound of sessions and
  permissions.
- `ctx.settingsSchemas` lists every module's schema (read-only, no values) for the module that validates writes, and
  `kernel.settingsOf(moduleId)` gives the server's pipeline the same port for a module it has no context for (the rate
  limits).
- Settings are not for secrets: those go through `ctx.deps['core.settings'].getSecret(name)` (see `core.settings`).

## Database and migrations

- Each module has its own migration folder and its own journal table, `kernel_migrations_<id>`
  ([ADR-0004](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0004-migration-journal-and-locking.md)). Write `db/schema.ts`, then run
  `pnpm db:generate --filter @divportal/<package>`; commit the generated folder.
- Migrations run in dependency order at every start, under one advisory lock, so two processes
  starting together migrate once. `divportal migrate` runs them and exits.
- **Table-prefix rule.** Every table a module creates starts with its prefix. The check happens twice:
  on the Drizzle schema before the database is touched, and on `information_schema` inside the module's
  migration transaction. A table without the prefix rolls back the module's whole migration and stops
  the start-up, naming the table.
- Foreign keys may point only to core tables or to tables of a declared dependency. Never read or
  write another module's tables; call its public service.
- The kernel's own tables (`kernel_outbox`, `kernel_outbox_delivery`, `kernel_job_run`) live in
  `packages/kernel/migrations`. pg-boss keeps its queue tables in its own `pgboss` schema.

## Events

- Declare what you emit in `events.emits` with a versioned name and a Zod schema: `service.created@1`.
  Names are unique across the profile. Change the payload incompatibly by emitting `@2`.
- `ctx.events.emit(name, payload)` must run inside `ctx.db.tx()`. It validates the payload, then writes
  the event and one delivery row per subscribing module in that transaction. A rolled-back transaction
  produces no event.
- Subscribe with `events.on`. A module may subscribe to its own events and to events of its
  dependencies, nothing else. `system.ready` is a special name: the kernel calls it once, in process,
  after the services are built.
- Delivery is **at least once, per subscriber** ([ADR-0003](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0003-transactional-outbox-and-dispatcher.md)).
  A handler that throws is retried with backoff (5 s doubling, up to 15 min, 8 attempts), and then the
  delivery is `dead`. The other subscribers are not called again. So a handler must be **idempotent**
  and must not depend on the order of events.
- The dispatcher wakes on `LISTEN/NOTIFY` and also polls. It runs where the workers run.
- Dead deliveries: `listDeadDeliveries(db)`; lag and counts: `outboxStats(db)`. Maintenance: `deleteDeliveredEvents(db, { olderThan, limit })`
  removes events whose deliveries are all `delivered` (or that have none) and never one with a `pending` or `dead` delivery;
  `requeueDelivery(db, deliveryId)` puts a `dead` delivery back (`undefined` for anything else). `core.audit` hosts the jobs and routes
  that call them ([ADR-0024](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0024-kernel-maintenance-job-results-and-export.md)); the admin screens are M5.

## Jobs

A job is `{ name, schedule?, data?, handler, retry, timeoutSeconds }`:

- `name` starts with the module id (`example.notes.purge`).
- `schedule` is a cron expression in UTC. A new schedule also runs once right after it is created.
  A schedule you remove from the manifest is removed from the database at the next start.
- `data` is a Zod schema for `ctx.jobs.enqueue(name, data)`. Without it the job takes no data.
- `retry` is `{ limit, delaySeconds, backoff? }`; `timeoutSeconds` is how long the handler may run. The
  handler gets a `signal` that is aborted on timeout and at the end of a shutdown that outlasts its
  grace period. Honour it.
- Every attempt writes a row to `kernel_job_run` (status, start, end, duration, error, attempt, result):
  `listJobRuns(db, { jobName, status, limit, offset })`. A handler may return a `JobResult`, a flat record
  of counts and flags (`{ deleted: 12 }`); the kernel keeps it as `result` when the attempt succeeds, drops
  anything nested and cuts strings at 200 characters. Return numbers, never a name or an address.
  `deleteJobRuns(db, { olderThan, limit })` removes finished runs (never a `running` one).
- A run of a module that is not on (off by the operator, or unavailable) does not call the handler: it is
  recorded as succeeded with `result: { skipped: 'off' | 'unavailable' }` and not retried (DivPortal ADR-0003).
- `ctx.jobs.enqueue()` works from any process. **Jobs only run where the workers run**: in the web
  process with `WORKER_MODE=inline` (the default), or in `divportal worker`.

On SIGTERM the server stops taking new requests, jobs and events, lets what is running finish for up
to 30 seconds, and only then closes the database connections.

## Registries

A registry is an extension point. A module declares one with a Zod schema for its entries
(`registries`); modules that depend on it contribute entries (`contributes`), and the owner reads
them with `ctx.registry(name)`. New field types, value types, adapters, exporters and widgets are
registry entries, not `if` branches in the owner.

- A contribution needs the owner to be the module itself or one of its dependencies, and each entry
  must parse against the schema (the error names the entry and the field). What you read is the parsed
  value, with defaults applied.
- If a module has an optional dependency that is not in the profile, contributions and subscriptions
  to names that no module in the profile provides are skipped (and logged), because they may belong
  to that absent module. Without such a dependency they are errors.
- The kernel declares six registries itself, `kernel.authenticator`, `kernel.authorizer`,
  `kernel.settingsStore`, `kernel.auditSink`, `kernel.capabilitySource` and `kernel.moduleSwitch`, which any module
  may contribute to (see Routes, Settings, Audit and Capability gating). At most one entry may exist in each.

## Capability gating

DivPortal ADR-0003. A module lists the BrAPI calls it needs in `brapi`, spelled as `/serverinfo` spells them:

```ts
brapi: {
  requires: [{ service: 'studies', method: 'GET' }],
  optional: [{ service: 'seasons', method: 'GET' }],
},
```

The manifest refuses a call spelled another way (a slash at either end, a `brapi/v2/` prefix, a lower-case
method), a call listed twice, a call both required and optional, and a registry entry whose own `brapi` field
names a call that is not in the module's `brapi.optional`.

- **Capabilities.** The registry `kernel.capabilitySource` takes one entry, `{ read() }`, which answers the latest
  `/serverinfo` calls or `undefined` while there is none (`brapi.client` from M2). `createStaticCapabilitySource(calls)`
  is a source for tests and development, changeable with `set()`. A call is offered when the service matches after
  the server's spelling is normalised (slashes, `brapi/v2/`, path parameters compared by position), the method is
  listed, and the call names a `2.x` version or none. Nothing looks at `serverName`.
- **Fail closed.** Without a source, or before it has answered, no call is offered: every module that requires a call
  is unavailable. A module without `brapi.requires` is never affected. A source that fails keeps its last answer.
- **No restart.** Each process reads the source at most every 5 s (`capabilityCacheTtlMs`);
  `ctx.capabilities.refresh()` forgets the snapshot of the calling process at once.
- **States.** `ctx.modules` works out, in dependency order: `off` when the operator switched the module off
  (`kernel.moduleSwitch`, contributed by `core.settings`); else `unavailable` when a required call is missing, the
  capabilities are not known yet, or a required dependency is not on; else `on`. Core modules and modules another
  loaded module requires cannot be switched.
- **What "not on" means.** The server answers the module's routes with the 404 of an unknown path (pipeline step
  2b); the shell drops its pages, links and widgets; its jobs are skipped. Event handlers, CLI commands and
  `system.ready` still run.

## CLI commands

A module can add a command to the `divportal` CLI ([ADR-0009](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0009-module-cli-commands.md)):

```ts
commands: [
  {
    name: 'create-admin', // lower-case kebab case; unique in the profile; not start, worker, migrate, profile:generate, help
    description: 'Create an active administrator account.',
    usage: 'create-admin --username <name> --email <address>',
    async run(args, io, ctx) {
      const password = await io.readSecret('Password: '); // terminal prompt, or one line of stdin
      io.out('Created.');
      return 0; // the exit code; returning nothing is 0
    },
  },
],
```

- `divportal <name>` runs it. The CLI knows the commands from the manifests of the build, so a profile
  without the module has neither the command nor its line in the usage text. `kernel.commands` lists them
  without touching the database.
- `kernel.runCommand(name, args, io)` applies pending migrations and builds every module's services, then
  calls `run` with the module's own `ctx`. No routes are registered, no workers start, and **`system.ready`
  is not emitted**, so a command never triggers start-up behaviour.
- `io` is `out`, `err` and `readSecret`. **Never take a secret from `args`**: the process list and the shell
  history keep it. Never print one either; a command that has to is the exception to explain in its README.
- A command is an entry point like a route: it calls the module's service and holds no logic of its own.

### Documentation data: `env` and `displayName`

Besides what a manifest already declares, two fields describe a module for people (Scorpion's `docs:export`, ADR-0047, published them; DivPortal
left the export out, DivPortal ADR-0002): `displayName` (the name for people, shown on the About page) and `env`, `{ NAME: { description, secret?, required? } }`, the environment variables a module reads beyond the kernel's own
(`core.settings` declares `SECRETS_KEY` and `SECRETS_KEY_NEXT`). The kernel's variables are the Zod `envSchema` of `config.ts`, whose `.describe()` texts are
the descriptions; `ENV_SECRETS` names the ones that hold a secret.

## Routes

Define a route with `createRoute()` from `@divportal/contracts`; it wraps `@hono/zod-openapi`, so the
same Zod schemas validate the request and produce the OpenAPI document.

- It **must** declare `permission: '<a permission id of this module>'`, or `public: true` together with
  a `publicReason`. The type checker enforces it, and registration checks it again and names the
  module and route: `example.notes: GET /notes needs a permission (or public: true with a
publicReason)`. A permission of another module, a duplicate method and path, and a path without a
  leading `/` are rejected too.
- Register in `routes(r, ctx)`: `r.internal(route, handler)` serves `/api/internal/...` for the web
  UI; `r.public('v1', route, handler)` serves `/api/v1/...`. Everything is mounted under `BASE_PATH`.
- Handlers are thin: parse (Zod does it), call one service method, map the result. Throw the domain
  errors `NotFound`, `Conflict`, `Forbidden`, `Unauthorized`, `Invalid` from `@divportal/contracts`; the
  error mapper turns them into RFC 9457 `application/problem+json`. Anything else that is thrown is a
  500 that shows only the request id.
- The request body is limited to 1 MiB. An upload route raises the limit for itself with
  `maxBodyBytes: <bytes>` in `createRoute()`; the limit is looked up by method and path, can only
  go up, and applies to that route alone (a request over it is 413, before the body is read). A
  binary body is declared with `content: { 'application/octet-stream': ... }` and read in the handler
  with `c.req.arrayBuffer()`; Zod does not validate it, so the service checks the bytes.
- Lists use `listEnvelope(itemSchema)`, `paginationQuery()` and `paginate()`: the v1 envelope
  `{ metadata: { currentPage, pageSize, totalCount, totalPages }, result }` with 0-based pages and a
  stable order (sort by a key, then by id).

Every request passes the pipeline in this order: request id → security headers → logging →
**authentication** → body size limit (413) → Zod validation (422) → **authorisation hook** → handler →
error mapper.

- Authentication is the registry `kernel.authenticator`: `core.identity` contributes the entry that turns a
  session cookie or a token into an `Actor` (`@divportal/contracts`). With no credentials the actor is
  `anonymous`, which a `public: true` route accepts. Bad credentials are a 401 on any other route; on a
  public route they only mean "not signed in". Read the actor in a handler with `c.get('actor')`
  ([ADR-0006](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0006-actor-authenticator-interim-authorisation.md)).
- The authorisation hook is the registry `kernel.authorizer`; until `core.authz` contributes to it (M3)
  every route that is not public answers 403
  ([ADR-0005](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0005-deny-by-default-before-authz.md)). It receives the actor too. Tests that
  need to get through use `testAuthorizer()` from `@divportal/testing`.

In the service layer, check resource-scoped permissions again (`ctx.authz.require`, M3).

### Audit

`createRoute({ audit })` takes `true` or `{ body?: boolean, redact?: string[] }`. With `audit` the pipeline writes an entry after the
handler has returned, **also for a call that was turned away** (401, 403, 429) or was invalid (422): who (the actor, `anonymous` when the
credentials failed), the route template, the outcome, the client address (the `TRUSTED_PROXIES` rule). The body and the query string are
stored only with `body: true`, redacted by key name and capped; a route under `/auth/` cannot ask for it (registration fails). A failed
write is logged by request id and error code and never changes the response.

`ctx.audit(entry)` is for a service that changes something without emitting an event. Call it inside `ctx.db.tx()`: the entry commits or
rolls back with the change, and a failure rejects the call. Put ids and names in `payload`, never a secret.

Both go to the registry `kernel.auditSink`, which `core.audit` fills; without it they do nothing, so a profile without `core.audit`
works ([ADR-0021](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0021-audit-sink-redaction-and-append-only.md)).

## Profiles

`profiles/<name>.ts` lists the modules of one deployment:

```ts
import { defineProfile } from '@divportal/kernel';

export default defineProfile({
  name: 'explore',
  modules: ['core.identity', 'brapi.core', 'brapi.germplasm'],
});
```

`defineProfile()` checks the ids against the modules in the workspace (`WORKSPACE_MODULES`, written by
`pnpm modules:sync`; `pnpm check` fails when it is stale). `pnpm divportal profile:generate <name>`
writes `apps/server/src/generated/profile.ts` with static imports of the profile's manifests and makes
the server depend on exactly those modules; the Docker build does this for its `PROFILE`, so an image
holds only its profile's modules. Adding or removing a module means rebuilding the image and
restarting.

## Testing a module

Every service method gets an integration test against real Postgres, including a denied-permission
case and a rollback case for multi-row writes. `@divportal/testing` starts the database; build a kernel
over your module (and its dependencies) and call the service:

```ts
import { startPostgres } from '@divportal/testing';
import { createKernel, createLogger, loadConfig } from '@divportal/kernel';
import notes from '../module.ts';

const database = await startPostgres();
const kernel = createKernel({
  profile: { name: 'test', modules: ['example.notes'] },
  sources: [{ manifest: notes, packageJson }], // packageJson: import it from '../package.json'
  config: loadConfig({ DATABASE_URL: await database.createDatabase(), PROFILE: 'test' }),
  log: createLogger({ level: 'silent' }),
});
await kernel.start();
const service = kernel.services.get('example.notes') as NotesService;
// ... call the service, then:
await kernel.stop();
await database.stop();
```

The kernel's own tests (`src/*.test.ts`) and the fixture modules in `test/fixtures/` show more: two
kernels on one database to test parallel start-up, `kernel.dispatcher.dispatchOnce()` to drive event
delivery step by step, and `listJobRuns()` to see job history. Table-driven unit tests belong to the
pure parts (calculations, parsing, validation).

## Start-up errors

Start-up stops with the complete list of what is wrong, not the first problem.

| Message                                                          | Cause                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid configuration:`                                         | An environment variable is missing or invalid. Values are never echoed.                                                                                                                                                                 |
| `Cannot resolve profile "p":` then `a → b (not in profile "p")`  | `a` depends on `b` in its `package.json`; add `b` to the profile.                                                                                                                                                                       |
| `Cannot resolve profile "p":` then `dependency cycle: a → b → a` | Two or more modules depend on each other.                                                                                                                                                                                               |
| `Cannot load profile "p":`                                       | A module of the profile is missing from the build, is supplied twice, or its package name does not match its id.                                                                                                                        |
| `Invalid module "x":` / `Invalid manifest of …`                  | A manifest field is wrong; the field is named.                                                                                                                                                                                          |
| `Cannot compose profile "p":`                                    | A duplicate permission, event or registry; a permission with another module's prefix; overlapping table prefixes; a subscription or contribution to a module that is not a dependency; a registry entry that does not match its schema. |
| `Module "x" broke the table-prefix rule:`                        | A migration created a table without the module's prefix.                                                                                                                                                                                |
| `Cannot register routes:`                                        | A route without a permission of its module (or `public: true` with a reason), a duplicate route.                                                                                                                                        |
| `Cannot schedule job "x":`                                       | The `schedule` is not a valid cron expression.                                                                                                                                                                                          |
| `Wrong profile:`                                                 | `PROFILE` is not the profile this build contains.                                                                                                                                                                                       |
| `Cannot start core.settings:`                                    | `SECRETS_KEY` is missing or not 32 random bytes in base64 (or `SECRETS_KEY_NEXT` is invalid or equal to it). The message says how to generate one; values are never echoed.                                                             |
