import type { AnyHandler, AppRoute } from '@divportal/contracts';
import { brapiCallSchema, callKey, formatCall, type BrapiCall } from '@divportal/contracts/brapi';
import { z } from 'zod';
import { KernelStartupError } from './errors.ts';
import type { ModuleContext, ModuleServices } from './context.ts';

/** `brapi.germplasm`, `core.ui-shell`, `maturity`: dot-separated segments of lower-case kebab case. */
export const MODULE_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$/;
/** `service.created@1`. The version is part of the name. */
export const EVENT_NAME = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*)+@[1-9][0-9]*$/;
/** Lifecycle event emitted by the kernel after startup. Not versioned, not stored in the outbox. */
export const SYSTEM_READY = 'system.ready';

/** Command names: lower-case kebab case, as in `create-admin`. */
export const COMMAND_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/** Commands of the server itself; a module cannot take these names. */
export const RESERVED_COMMANDS: readonly string[] = [
  'start',
  'worker',
  'migrate',
  'profile:generate',
  'seed',
  'docs:export',
  'help',
];

/** An environment variable a module reads beyond the kernel's (`ModuleManifest.env`). */
export interface EnvDef {
  description: string;
  /** Holds a secret: documented, and never shown with a value. */
  secret?: boolean;
  /** The module does not start without it. */
  required?: boolean;
}

export interface PermissionDef {
  /** What the permission is checked against; `global` when omitted. */
  scope?: string;
  description: string;
  /**
   * Permissions of the same module whose scope on a token also passes the scope gate of this one (ADR-0015, "implied by").
   * Only the token's scope list is widened: the owner must still hold this permission (a role, or the policy of the
   * resource), so a token never does more than its owner. Needed where this permission is held through a policy, which the
   * token form cannot offer, and an offerable permission of the same module names it. One level only: an implying permission
   * has no `impliedBy` of its own.
   */
  impliedBy?: readonly string[];
}

/**
 * What a job may return to put in the job-run history: counts and flags, for example how many rows a
 * retention job removed. Never a name, an address or a secret.
 */
export type JobResult = Record<string, number | boolean | string>;

export interface JobDef<C = ModuleContext> {
  /** Prefixed with the module id: `brapi.germplasm.reminder`. */
  name: string;
  /** Cron expression in UTC (five fields). A new schedule also runs once right after it is created. */
  schedule?: string;
  /** Validates the data passed to `ctx.jobs.enqueue()`. Without it the job takes no data. */
  data?: z.ZodType;
  handler: (job: JobRun, ctx: C) => Promise<void | JobResult>;
  retry: { limit: number; delaySeconds: number; backoff?: boolean };
  /** Seconds before a running handler is considered failed. */
  timeoutSeconds: number;
}

export interface JobRun<Data = unknown> {
  id: string;
  name: string;
  data: Data;
  /** 1 for the first attempt. */
  attempt: number;
  /** Aborted when the job times out or the process is shutting down. */
  signal: AbortSignal;
}

export interface DomainEvent<Payload = unknown> {
  id: string;
  /** `service.created@1`. */
  name: string;
  payload: Payload;
  occurredAt: Date;
}

export type EventHandler<C = ModuleContext> = (event: DomainEvent, ctx: C) => Promise<void>;

/** What a command may use to talk to the person at the terminal. Never put a secret in `out` or `err`. */
export interface CommandIo {
  out(text: string): void;
  err(text: string): void;
  /**
   * Asks for a secret (a password) without echoing it: from the terminal when there is one, else
   * as one line of standard input. A secret must never come from the command line (`argv`), where
   * the process list and the shell history keep it.
   */
  readSecret(prompt: string): Promise<string>;
}

/** A command of the `divportal` CLI that a module contributes (`divportal <name>`). */
export interface CommandDef<C = ModuleContext> {
  /** `create-admin`. Unique across the profile and not one of `RESERVED_COMMANDS`. */
  name: string;
  /** One line for the usage text. */
  description: string;
  /** The arguments, for the usage text: `create-admin --username <name> --email <address>`. */
  usage?: string;
  /**
   * Runs once the database is migrated and the module's services are built, but with no HTTP
   * server, no routes and no `system.ready`. Returns the exit code (0 when it returns nothing).
   */
  run: (args: readonly string[], io: CommandIo, ctx: C) => Promise<number | void>;
}

/** What a module's `routes(r, ctx)` receives. Every route is checked when it is registered. */
export interface RouteRegistrar {
  /** A route under `/api/internal` for the SvelteKit UI. */
  internal<R extends AppRoute>(route: R, handler: AnyHandler): void;
  /** A route of a public API version, for example `r.public('v1', route, handler)`. */
  public<R extends AppRoute>(version: 'v1', route: R, handler: AnyHandler): void;
  /** The service object this module's `services()` returned. Handlers call it; they hold no logic. */
  service<T = unknown>(): T;
}

/**
 * The BrAPI calls a module needs, spelled as `/serverinfo` spells them (DivPortal ADR-0003). A missing
 * required call makes the module unavailable; a missing optional call hides only the registry entries
 * (widgets) that name it in their own `brapi` field.
 */
export interface BrapiRequirements {
  requires?: readonly BrapiCall[];
  optional?: readonly BrapiCall[];
}

/** Who reads a module's service through `ctx.deps` (`ModuleManifest.consumerView`). Filled by the kernel, never by the caller. */
export interface ServiceConsumer {
  /** The id of the module whose `ctx.deps` is read. */
  readonly id: string;
  /** That module's `brapi` declaration, as its manifest states it. */
  readonly brapi: Readonly<BrapiRequirements>;
}

export interface ModuleManifest<Services = unknown, C = ModuleContext> {
  /** Dotted id. The package name is `@divportal/<id with dots as dashes>`. */
  id: string;
  version: string;
  /** A short name for people ("Germplasm"), shown on the About page. Default: the id. */
  displayName?: string;
  /**
   * Prefix of the module's table names. Defaults to the id with dots and dashes as underscores
   * plus `_` (`brapi.germplasm` → `brapi_germplasm_`). See ADR 0004.
   */
  tablePrefix?: string;
  /**
   * The environment variables this module reads, beyond the kernel's (`SECRETS_KEY` of core.settings). Documentation only: the module
   * still validates them itself. `divportal docs:export` publishes them (ADR-0047).
   */
  env?: Record<string, EnvDef>;
  /** Permission ids, each starting with `<id>.`. */
  permissions?: Record<string, PermissionDef>;
  /** The BrAPI calls the module needs (DivPortal ADR-0003). Code may use only calls declared here. */
  brapi?: BrapiRequirements;
  /** Validates the module's settings JSON. */
  settings?: z.ZodType;
  /** Drizzle tables (lazy import). */
  schema?: () => Promise<Record<string, unknown>>;
  /** Folder with the module's Drizzle migrations: an absolute path or a `file:` URL. */
  migrations?: string | URL;
  services?: (ctx: C) => Services | Promise<Services>;
  /**
   * What another module gets for `ctx.deps['<this id>']`, instead of the service object itself: a
   * view built once per consumer, with the consumer's id and declarations filled in by the kernel
   * from the dependency graph (DivPortal ADR-0004, section 3). A module therefore cannot claim to be
   * another one. Without it every consumer gets the service object.
   */
  consumerView?: (service: Services, consumer: ServiceConsumer) => unknown;
  routes?: (r: RouteRegistrar, ctx: C) => void;
  jobs?: JobDef<C>[];
  /** Commands of the `divportal` CLI. They run with the module's services and no web server. */
  commands?: CommandDef<C>[];
  events?: {
    /** Event name → payload schema. */
    emits?: Record<string, z.ZodType>;
    /** Event name → handler. Only events of the module itself or of its dependencies. */
    on?: Record<string, EventHandler<C>>;
  };
  /** Registries this module declares: name → schema of one entry. */
  registries?: Record<string, z.ZodType>;
  /** Entries for registries: registry name → entries. */
  contributes?: Record<string, readonly unknown[]>;
  /** Lazy import of the module's UI. Stored only; the shell uses it from M5. */
  ui?: () => Promise<unknown>;
}

const zodType = z.custom<z.ZodType>((value) => value instanceof z.ZodType, 'expected a Zod schema');
const fn = z.custom<(...args: never[]) => unknown>(
  (value) => typeof value === 'function',
  'expected a function',
);
const recordOf = <T extends z.ZodType>(value: T) => z.record(z.string(), value);

const manifestSchema = z.strictObject({
  id: z
    .string()
    .regex(MODULE_ID, 'must be dot-separated lower-case kebab case, e.g. "brapi.germplasm"'),
  version: z.string().regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, 'must be a semantic version'),
  displayName: z.string().min(1).max(60).optional(),
  tablePrefix: z
    .string()
    .regex(/^[a-z][a-z0-9]*(_[a-z0-9]+)*_$/, 'must be lower-case snake case ending in "_"')
    .optional(),
  env: recordOf(
    z.strictObject({
      description: z.string().min(1),
      secret: z.boolean().optional(),
      required: z.boolean().optional(),
    }),
  ).optional(),
  permissions: recordOf(
    z.strictObject({
      scope: z.string().min(1).optional(),
      description: z.string().min(1),
      impliedBy: z.array(z.string().min(1)).min(1).optional(),
    }),
  ).optional(),
  brapi: z
    .strictObject({
      requires: z.array(brapiCallSchema).optional(),
      optional: z.array(brapiCallSchema).optional(),
    })
    .optional(),
  settings: zodType.optional(),
  schema: fn.optional(),
  migrations: z.union([z.string().min(1), z.instanceof(URL)]).optional(),
  services: fn.optional(),
  consumerView: fn.optional(),
  routes: fn.optional(),
  jobs: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        schedule: z.string().min(1).optional(),
        data: zodType.optional(),
        handler: fn,
        retry: z.strictObject({
          limit: z.number().int().min(0).max(100),
          delaySeconds: z.number().int().min(0),
          backoff: z.boolean().optional(),
        }),
        timeoutSeconds: z.number().int().min(1),
      }),
    )
    .optional(),
  commands: z
    .array(
      z.strictObject({
        name: z.string().regex(COMMAND_NAME, 'must be lower-case kebab case, e.g. "create-admin"'),
        description: z.string().min(1),
        usage: z.string().min(1).optional(),
        run: fn,
      }),
    )
    .optional(),
  events: z
    .strictObject({
      emits: recordOf(zodType).optional(),
      on: recordOf(fn).optional(),
    })
    .optional(),
  registries: recordOf(zodType).optional(),
  contributes: recordOf(z.array(z.unknown())).optional(),
  ui: fn.optional(),
});

/**
 * Declares a module. Validated by the loader at startup; see `validateManifest`.
 *
 * Name the dependencies you use as type arguments so that `ctx.deps` is typed from their
 * `public.ts`: `defineModule<Service, 'brapi.core', 'brapi.phenotyping'>({ ... })` for one required
 * and one optional dependency. The type arguments only shape `ctx.deps`; the dependencies
 * themselves come from package.json (ADR 0002). A fourth argument types `ctx.settings.get()`:
 * pass `z.output<typeof settingsSchema>`.
 */
export function defineModule<
  Services = unknown,
  Required extends keyof ModuleServices = never,
  Optional extends keyof ModuleServices = never,
  Settings = unknown,
>(manifest: ModuleManifest<Services, ModuleContext<Required, Optional, Settings>>): ModuleManifest {
  return manifest as unknown as ModuleManifest;
}

function describeIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String).join('.');
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

/** Checks the shape of a manifest and the rules that need no other module. */
export function validateManifest(manifest: unknown, source: string): ModuleManifest {
  const parsed = manifestSchema.safeParse(manifest);
  if (!parsed.success) {
    const id = (manifest as { id?: unknown } | null)?.id;
    const who = typeof id === 'string' ? `module "${id}"` : `manifest of ${source}`;
    throw new KernelStartupError(`Invalid ${who}:`, describeIssues(parsed.error));
  }
  const value = manifest as ModuleManifest;
  const problems: string[] = [];

  for (const id of Object.keys(value.permissions ?? {})) {
    if (!id.startsWith(`${value.id}.`) || id.length === value.id.length + 1) {
      problems.push(`permission "${id}" must be prefixed with the module id ("${value.id}.")`);
    }
  }
  for (const job of value.jobs ?? []) {
    if (!job.name.startsWith(`${value.id}.`)) {
      problems.push(`job "${job.name}" must be prefixed with the module id ("${value.id}.")`);
    }
  }
  const jobNames = (value.jobs ?? []).map((job) => job.name);
  for (const name of jobNames.filter((name, index) => jobNames.indexOf(name) !== index)) {
    problems.push(`job "${name}" is declared twice`);
  }
  const commandNames = (value.commands ?? []).map((command) => command.name);
  for (const name of commandNames) {
    if (RESERVED_COMMANDS.includes(name))
      problems.push(`command "${name}" is a command of the server`);
  }
  for (const name of commandNames.filter((name, index) => commandNames.indexOf(name) !== index)) {
    problems.push(`command "${name}" is declared twice`);
  }
  for (const name of Object.keys(value.events?.emits ?? {})) {
    if (!EVENT_NAME.test(name)) {
      problems.push(`event "${name}" must be versioned, for example "service.created@1"`);
    }
  }
  for (const name of Object.keys(value.events?.on ?? {})) {
    if (name !== SYSTEM_READY && !EVENT_NAME.test(name)) {
      problems.push(`subscription "${name}" must be a versioned event name or "${SYSTEM_READY}"`);
    }
  }
  problems.push(...brapiProblems(value));
  if (problems.length > 0) throw new KernelStartupError(`Invalid module "${value.id}":`, problems);
  return value;
}

/**
 * The rules of `brapi` (DivPortal ADR-0003, section 7): no call twice in a list, none both required and
 * optional, and a contribution that names calls in its own `brapi` field names only optional calls of
 * its module. The last rule is generic, so any registry may let its entries declare optional calls.
 */
function brapiProblems(manifest: ModuleManifest): string[] {
  const problems: string[] = [];
  const requires = manifest.brapi?.requires ?? [];
  const optional = manifest.brapi?.optional ?? [];
  for (const [list, name] of [
    [requires, 'requires'],
    [optional, 'optional'],
  ] as const) {
    const keys = list.map(callKey);
    for (const [index, key] of keys.entries()) {
      if (keys.indexOf(key) !== index) problems.push(`brapi.${name}: "${key}" is listed twice`);
    }
  }
  const required = new Set(requires.map(callKey));
  for (const call of optional) {
    if (required.has(callKey(call)))
      problems.push(`brapi: "${formatCall(call)}" is both required and optional`);
  }
  const declared = new Set(optional.map(callKey));
  for (const [registry, entries] of Object.entries(manifest.contributes ?? {})) {
    entries.forEach((entry, index) => {
      const calls = (entry as { brapi?: unknown } | null)?.brapi;
      if (calls === undefined) return;
      const parsed = z.array(brapiCallSchema).safeParse(calls);
      if (!parsed.success) {
        problems.push(`${registry} entry ${index}: brapi must be a list of calls`);
        return;
      }
      for (const call of parsed.data) {
        if (!declared.has(callKey(call)))
          problems.push(
            `${registry} entry ${index}: "${formatCall(call)}" is not in the module's brapi.optional`,
          );
      }
    });
  }
  return problems;
}
