// The real thing, for the browser tests: a PostgreSQL container, the API server and the web server as
// separate processes (as an image runs them), once per base path. Nothing is faked. A test never calls
// a third party: the password breach check is switched off in the stored settings (as `cli.test.ts`
// does), and no mail relay is configured.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { generateLargeTrial, startBrapiMock, type StartedMock } from '@divportal/brapi-mock';
import { startPostgres, type StartedPostgres } from '@divportal/testing';
import pg from 'pg';

const repo = resolve(import.meta.dirname, '../../../..');
export const ADMIN = {
  username: 'root',
  email: 'root@example.org',
  password: 'a long password for the admin',
};

export interface StackSpec {
  name: string;
  basePath: string;
  webPort: number;
  apiPort: number;
  /**
   * `false`: a fresh install with no administrator, for the first-admin form (the one-time token is
   * printed on the API's standard error, which the log of the stack keeps). Default `true`: the
   * administrator `ADMIN` exists, as for every other journey.
   */
  admin?: boolean;
  /** The spec files of the project (default: every spec except those that need a fresh install). */
  testMatch?: string;
  /**
   * `true`: the API starts from `apps/server/src/testing/e2e-gating-server.ts`, which adds the fixture modules of
   * capability gating and a static capability source (DivPortal ADR-0003). Only the gating spec runs on it.
   */
  gating?: boolean;
  /**
   * `true`: the API starts from `e2e-gating-server.ts` with brapi.client as the capability source and `test.gating`,
   * and the stack starts a brapi-mock with the recorded MIRA 0.6.0 set (DivPortal ADR-0004). Only the BrAPI spec runs on it.
   */
  brapi?: boolean;
  /**
   * The fixture set of a `brapi` stack's mock (default `BRAPI_FIXTURES`); `large-trial` is generated
   * (`generateLargeTrial`, DivPortal ADR-0009, section 11). A stack with its own set runs only `testMatch`, and its
   * deployment is connected before it starts, with a rate budget the performance check does not measure.
   */
  brapiFixtures?: string;
  /**
   * `true`: the smoke test (DivPortal ADR-0005, section 11). The full profile, connected by its spec to the real
   * server in `SMOKE_BRAPI_URL`; a token only when `SMOKE_BRAPI_TOKEN` is set, piped into `set-secret`; the quirk flags
   * of brapi.client named in `SMOKE_BRAPI_QUIRKS` (comma-separated) stored as on. It starts only
   * when `E2E_STACKS` names it (`pnpm test:smoke`), never in `pnpm test:e2e`.
   */
  smoke?: boolean;
  /** brapi-mock switches off every `POST search/*` and every single-item call (a path with `{`) of its set. */
  fewerCalls?: boolean;
}

/** The mock BrAPI server of a stack, for the spec that enters its address and token. */
export interface StackBrapi {
  url: string;
  token: string;
  /** The fixture set it serves, for the journeys' data (`journey-data.ts`). */
  fixtures: string;
}

export interface Stack extends StackSpec {
  origin: string;
  /** The connection string of the stack's own database, for a test that reads a mail or ages a session. */
  databaseUrl: string;
  /** The stack's `SECRETS_KEY`, for a second node that runs one piece of the product against the same database. */
  secretsKey: string;
  /** The mock BrAPI server of the stack `brapi`. */
  brapiMock?: StackBrapi;
  /** Everything the two processes wrote, for a failing test. */
  logs: () => string;
  stop: () => Promise<void>;
}

/** The swappability check (ADR-0009, section 11): the M5 journey on another server's data; stack `brapi-swap` only. */
export const SWAP_SPEC = 'brapi-swap.spec.ts';
/** The performance check of the results view; it runs on the stack `brapi-large` only. */
export const LARGE_SPEC = 'brapi-large.spec.ts';

/** The stacks the projects of `playwright.config.ts` use. */
export const SPECS: StackSpec[] = [
  { name: 'root', basePath: '/', webPort: 4173, apiPort: 4183 },
  { name: 'nested', basePath: '/a/b', webPort: 4174, apiPort: 4184 },
  // A fresh install, with no administrator: only the bootstrap journey runs on it.
  { name: 'fresh-root', basePath: '/', webPort: 4175, apiPort: 4185, admin: false },
  // The full profile plus the fixture modules of capability gating: only the gating spec runs on it.
  { name: 'gating', basePath: '/', webPort: 4176, apiPort: 4186, gating: true },
  // The full profile with brapi.client and a mock BrAPI server: only the BrAPI spec runs on it.
  { name: 'brapi', basePath: '/', webPort: 4177, apiPort: 4187, brapi: true },
  // A generated trial of 10,000 units: only the performance check of the results view runs on it (ADR-0009).
  {
    name: 'brapi-large',
    basePath: '/',
    // Not 4190: fetch refuses that port (ManageSieve is on the Fetch standard's list of bad ports).
    webPort: 4181,
    apiPort: 4191,
    brapi: true,
    brapiFixtures: 'large-trial',
    testMatch: LARGE_SPEC,
  },
  // The swappability check (ADR-0009, section 11): the BrAPI test server's recorded set, with every search and
  // single-item call switched off, so the GET fallbacks run. Only the M5 journey runs on it.
  {
    name: 'brapi-swap',
    basePath: '/',
    webPort: 4179,
    apiPort: 4189,
    brapi: true,
    brapiFixtures: 'brapi-test-server-2026-12',
    fewerCalls: true,
    testMatch: SWAP_SPEC,
  },
  // The full profile against a real BrAPI server: only the smoke spec runs on it, and only in `pnpm test:smoke`.
  { name: 'smoke', basePath: '/', webPort: 4178, apiPort: 4188, smoke: true },
];

/** The spec that needs a fresh install; every other spec runs on the stacks that have an administrator. */
export const FRESH_SPEC = 'bootstrap.spec.ts';
/** The spec that needs the fixture modules of capability gating; it runs on the stack `gating` only. */
export const GATING_SPEC = 'module-gating.spec.ts';
/** The spec that needs brapi.client and the mock BrAPI server; it runs on the stack `brapi` only. */
export const BRAPI_SPEC = 'brapi-server.spec.ts';
/** The specs of the stack `smoke`, which run nowhere else. */
export const SMOKE_SPECS = 'smoke/*.spec.ts';
/** The recorded set the mock of the stack `brapi` serves: MIRA 0.6.0's 16 calls. */
export const BRAPI_FIXTURES = 'mira-0.6.0';

const prefix = (basePath: string) => (basePath === '/' ? '' : basePath);

function run(args: string[], env: NodeJS.ProcessEnv, input?: string) {
  const result = spawnSync('node', args, { cwd: repo, env, input, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`node ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`);
  }
}

async function until(check: () => Promise<boolean>, what: string, logs: () => string) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${what} did not come up in time.\n${logs()}`);
}

export async function startStack(spec: StackSpec, database: StartedPostgres): Promise<Stack> {
  const url = await database.createDatabase();
  let mock: StartedMock | undefined;
  const brapiToken = `e2e-${randomBytes(12).toString('hex')}`;
  const fixtures = spec.brapiFixtures ?? BRAPI_FIXTURES;
  if (spec.brapi)
    mock = await startBrapiMock({
      fixtures: fixtures === 'large-trial' ? generateLargeTrial() : fixtures,
      token: brapiToken,
    });
  if (mock && spec.fewerCalls) {
    const off = mock.fixtures.serverinfo.calls
      .flatMap((call) => call.methods.map((method) => `${method.toUpperCase()} ${call.service}`))
      .filter(
        (key) => key.startsWith('POST search/') || (key.startsWith('GET ') && key.includes('{')),
      );
    mock.switches = { ...mock.switches, calls: Object.fromEntries(off.map((key) => [key, false])) };
  }
  const origin = `http://localhost:${spec.webPort}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: url,
    PROFILE: 'full',
    BASE_PATH: spec.basePath,
    ORIGIN: origin,
    LOG_LEVEL: 'warn',
    SECRETS_KEY: randomBytes(32).toString('base64'),
    // The web process is the API's only peer; its X-Forwarded-For tells who the caller was.
    TRUSTED_PROXIES: '127.0.0.1,::1',
    // The mock listens on loopback over http; only this stack's deployment allows it.
    ...(spec.brapi ? { E2E_CAPABILITIES: 'brapi', BRAPI_PRIVATE_HOSTS: '127.0.0.1' } : {}),
    ...(spec.gating ? { E2E_CAPABILITIES: 'static' } : {}),
    ...(spec.brapiFixtures === 'large-trial' ? { E2E_PHENOTYPING_MEMO_MS: '5000' } : {}),
  };
  delete env.NODE_ENV;

  run(['apps/server/src/cli.ts', 'migrate'], env);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `insert into settings_setting (module_id, value, version) values ('core.identity', $1, 1)`,
      [JSON.stringify({ passwordBreachCheck: false })],
    );
    // The journeys sign in many times a minute from one address; the limits have their own tests.
    await client.query(
      `insert into settings_setting (module_id, value, version) values ('core.settings', $1, 1)`,
      [
        JSON.stringify({
          rateLimits: {
            default: { burst: 10_000, perMinute: 10_000 },
            strict: { burst: 10_000, perMinute: 10_000 },
          },
        }),
      ],
    );
    // The relay does not exist, so every delivery fails and is retried later with its body kept. With the
    // default transport `none` the delivery job records a mail as sent and wipes the body of a sensitive
    // one, and a journey that reads the link from the table would race that job.
    await client.query(
      `insert into settings_setting (module_id, value, version) values ('core.notifications', $1, 1)`,
      [
        JSON.stringify({
          emailTransport: 'smtp',
          smtp: { host: 'relay.invalid' },
          maxAttempts: 20,
        }),
      ],
    );
    // A stack with its own fixture set starts connected, with a budget that never makes its checks wait.
    if (mock && spec.brapiFixtures) {
      await client.query(
        `insert into settings_setting (module_id, value, version) values ('brapi.client', $1, 1)`,
        [JSON.stringify({ baseUrl: mock.url, rate: { perMinute: 6000, burst: 100 } })],
      );
    }
    // The deviations of the smoke run's server, as its workflow names them.
    const smokeQuirks = (process.env.SMOKE_BRAPI_QUIRKS ?? '').split(',').filter(Boolean);
    if (spec.smoke && smokeQuirks.length > 0) {
      await client.query(
        `insert into settings_setting (module_id, value, version) values ('brapi.client', $1, 1)`,
        [JSON.stringify({ quirks: Object.fromEntries(smokeQuirks.map((name) => [name, true])) })],
      );
    }
  } finally {
    await client.end();
  }
  if (mock && spec.brapiFixtures) {
    run(['apps/server/src/cli.ts', 'set-secret', 'brapi.client.token'], env, `${brapiToken}\n`);
  }
  if (spec.admin !== false) {
    run(
      [
        'apps/server/src/cli.ts',
        'create-admin',
        '--username',
        ADMIN.username,
        '--email',
        ADMIN.email,
      ],
      env,
      `${ADMIN.password}\n`,
    );
  }
  // The token of a smoke run, if its server needs one: on standard input, never an argument or a log line.
  const smokeToken = process.env.SMOKE_BRAPI_TOKEN;
  if (spec.smoke && smokeToken) {
    run(['apps/server/src/cli.ts', 'set-secret', 'brapi.client.token'], env, `${smokeToken}\n`);
  }

  let log = '';
  // Also on disk, for a test that fails in a worker (which cannot see this process's memory).
  mkdirSync(resolve(import.meta.dirname, '../../test-results'), { recursive: true });
  const logFile = resolve(import.meta.dirname, `../../test-results/stack-${spec.name}.log`);
  writeFileSync(logFile, '');
  const children: ChildProcess[] = [];
  const start = (label: string, args: string[], extra: NodeJS.ProcessEnv) => {
    const child = spawn('node', args, { cwd: repo, env: { ...env, ...extra }, stdio: 'pipe' });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk: Buffer) => {
        const text = `[${spec.name} ${label}] ${chunk.toString()}`;
        log += text;
        appendFileSync(logFile, text);
      });
    }
    children.push(child);
  };
  const fixtureServer = spec.gating || spec.brapi;
  start(
    'api',
    [
      fixtureServer ? 'apps/server/src/testing/e2e-gating-server.ts' : 'apps/server/src/cli.ts',
    ].concat(fixtureServer ? [] : ['start']),
    { PORT: String(spec.apiPort) },
  );
  start('web', ['apps/web/src/front/main.ts'], {
    PORT: String(spec.webPort),
    API_ORIGIN: `http://127.0.0.1:${spec.apiPort}`,
  });

  const logs = () => log;
  // Ready through the public origin: this also proves the proxy passes /readyz.
  await until(
    async () => (await fetch(`${origin}${prefix(spec.basePath)}/readyz`)).ok,
    `the ${spec.name} stack`,
    logs,
  );

  return {
    ...spec,
    origin,
    databaseUrl: url,
    secretsKey: env.SECRETS_KEY!,
    ...(mock ? { brapiMock: { url: mock.url, token: brapiToken, fixtures } } : {}),
    logs,
    stop: async () => {
      await mock?.close();
      await Promise.all(
        children.map(
          (child) =>
            new Promise<void>((done) => {
              child.once('exit', () => done());
              child.kill('SIGTERM');
              setTimeout(() => child.kill('SIGKILL'), 15_000).unref();
            }),
        ),
      );
    },
  };
}

/**
 * Starts the stacks of `SPECS`, or only those named in `only` (`E2E_STACKS`, see `scripts/e2e-parallel.ts`: two runs,
 * one per base path, each with its own database and its own ports, which `SPECS` already keeps apart).
 */
export async function startAll(
  only?: readonly string[],
): Promise<{ stacks: Stack[]; stop: () => Promise<void> }> {
  const database = await startPostgres();
  const stacks: Stack[] = [];
  try {
    // The smoke stack only when asked for by name: it needs a real BrAPI server.
    const chosen = SPECS.filter((entry) => (only ? only.includes(entry.name) : !entry.smoke));
    for (const spec of chosen) {
      stacks.push(await startStack(spec, database));
    }
  } catch (error) {
    await Promise.all(stacks.map((stack) => stack.stop()));
    await database.stop();
    throw error;
  }
  return {
    stacks,
    stop: async () => {
      await Promise.all(stacks.map((stack) => stack.stop()));
      await database.stop();
    },
  };
}
