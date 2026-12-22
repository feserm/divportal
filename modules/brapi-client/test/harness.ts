// Starts brapi.client over real Postgres with the real core.authz and core.settings, its own `/serverinfo` capability
// source, and brapi-mock as the BrAPI server. A fixture consumer, `test.reader`, declares a few calls, so the
// tests read through exactly the view a feature module gets from the kernel.
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { UserActor } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import { startBrapiMock, type StartedMock } from '@divportal/brapi-mock';
import authzModule from '@divportal/core-authz/module';
import authzPackage from '@divportal/core-authz/package.json' with { type: 'json' };
import settingsPackage from '@divportal/core-settings/package.json' with { type: 'json' };
import {
  createSettingsModule,
  type SettingsInternalsBundle,
} from '@divportal/core-settings/module';
import {
  createKernel,
  createLogger,
  defineModule,
  loadConfig,
  type Kernel,
  type ServerCall,
} from '@divportal/kernel';
import {
  makeRoleAssignment,
  makeSecretsKey,
  startPostgres,
  type StartedPostgres,
} from '@divportal/testing';
import { afterAll, afterEach, beforeAll } from 'vitest';
import {
  createBrapiClientModule,
  TOKEN_SECRET,
  type BrapiClientInternals,
  type BrapiClientModuleOptions,
} from '../module.ts';
import { normaliseBaseUrl } from '../settings-schema.ts';
import packageJson from '../package.json' with { type: 'json' };
import type { BrapiClient } from '../service/client.ts';

export const MOCK_TOKEN = 'mock-token-0123456789';

/** The calls `test.reader` declares. */
export const READER_CALLS: { requires: BrapiCall[]; optional: BrapiCall[] } = {
  requires: [
    { service: 'studies', method: 'GET' },
    { service: 'germplasm', method: 'GET' },
  ],
  optional: [
    { service: 'studies/{studyDbId}', method: 'GET' },
    { service: 'germplasm/{germplasmDbId}/mcpd', method: 'GET' },
    { service: 'search/germplasm', method: 'POST' },
    { service: 'search/observationunits', method: 'POST' },
    { service: 'observationunits', method: 'GET' },
    { service: 'locations', method: 'GET' },
    // Declared, but never allowed: v1 is read-only.
    { service: 'observations', method: 'POST' },
  ],
};

export interface Started {
  kernel: Kernel;
  brapi: BrapiClientInternals;
  /** The view of `test.reader`, as the kernel hands it to that module. */
  reader: BrapiClient;
  settings: SettingsInternalsBundle;
  mock: StartedMock;
  logs: string[];
  /** Stores `calls` as the last good `/serverinfo` of the mock's address, without asking it. */
  offer(calls: readonly ServerCall[]): Promise<void>;
  /** Reads the mock's `/serverinfo` as the job does, then forgets that request of the mock. */
  offerMock(): Promise<void>;
  admin: UserActor;
  actorOf: (...roles: string[]) => Promise<UserActor>;
  /** Saves settings of brapi.client as an administrator would (the whole object, merged with the base URL). */
  configure: (values?: Record<string, unknown>) => Promise<void>;
  setToken: (value: string) => Promise<void>;
  deliver: () => Promise<void>;
}

export function useBrapiClient(options: { fixtures?: string } = {}) {
  let server: StartedPostgres;
  let mock: StartedMock;
  const open: Kernel[] = [];
  // One key for every kernel of a test file: two kernels over one database are two processes of one deployment.
  const secretsKey = makeSecretsKey();
  beforeAll(async () => {
    [server, mock] = await Promise.all([
      startPostgres(),
      startBrapiMock({ fixtures: options.fixtures ?? 'minimal', token: MOCK_TOKEN }),
    ]);
  }, 120_000);
  afterEach(async () => {
    await Promise.all(open.splice(0).map((kernel) => kernel.stop()));
    mock?.reset();
  });
  afterAll(async () => {
    await Promise.all([server?.stop(), mock?.close()]);
  });

  return {
    mock: () => mock,
    async start(
      startOptions: {
        databaseUrl?: string;
        module?: BrapiClientModuleOptions;
        token?: string;
      } = {},
    ): Promise<Started> {
      const logs: string[] = [];
      const log = createLogger({
        level: 'trace',
        destination: new Writable({
          write(chunk: Buffer, _encoding, callback) {
            logs.push(chunk.toString());
            callback();
          },
        }),
      });
      const databaseUrl = startOptions.databaseUrl ?? (await server.createDatabase());
      const reader = defineModule({
        id: 'test.reader',
        version: '0.0.0',
        brapi: READER_CALLS,
        services: (ctx) => ({ client: (ctx.deps as Record<string, unknown>)['brapi.client'] }),
      });
      const kernel = createKernel({
        profile: {
          name: 'brapi-test',
          modules: ['core.authz', 'core.settings', 'brapi.client', 'test.reader'] as never,
        },
        sources: [
          { manifest: authzModule, packageJson: authzPackage },
          {
            manifest: createSettingsModule({ env: { SECRETS_KEY: secretsKey } }),
            packageJson: settingsPackage,
          },
          {
            manifest: createBrapiClientModule({
              env: { BRAPI_PRIVATE_HOSTS: '127.0.0.1' },
              ...startOptions.module,
            }),
            packageJson,
          },
          {
            manifest: reader,
            packageJson: {
              name: '@divportal/test-reader',
              dependencies: { '@divportal/brapi-client': '*' },
            },
          },
        ],
        modulePackages: {
          'core.authz': '@divportal/core-authz',
          'core.settings': '@divportal/core-settings',
          'brapi.client': '@divportal/brapi-client',
          // Not in this profile: its registries (the pages) are skipped.
          'core.ui-shell': '@divportal/core-ui-shell',
          'test.reader': '@divportal/test-reader',
        },
        config: loadConfig({ DATABASE_URL: databaseUrl, PROFILE: 'brapi-test' }),
        log,
        capabilityCacheTtlMs: 0,
      });
      open.push(kernel);
      await kernel.start();
      const settings = kernel.services.get('core.settings') as SettingsInternalsBundle;
      const actorOf: Started['actorOf'] = async (...roles) => {
        const user = { id: randomUUID() };
        for (const role of roles) await makeRoleAssignment(kernel.pool, user, role);
        return {
          kind: 'user',
          userId: user.id,
          username: `user-${user.id.slice(0, 8)}`,
          roles: [],
          via: 'session',
        };
      };
      const admin = await actorOf('admin');
      const brapi = kernel.services.get('brapi.client') as BrapiClientInternals;
      const started: Started = {
        kernel,
        brapi,
        reader: (kernel.services.get('test.reader') as { client: BrapiClient }).client,
        settings,
        mock,
        logs,
        async offer(calls) {
          await kernel.pool.query(
            `insert into brapi_client_serverinfo (base_url, calls, taken_at, checked_at)
             values ($1, $2, now(), now())
             on conflict (base_url) do update set calls = excluded.calls, taken_at = now()`,
            [normaliseBaseUrl(mock.url), JSON.stringify(calls)],
          );
          kernel.capabilities.refresh();
        },
        async offerMock() {
          await brapi.serverinfo.read();
          mock.requests.length = 0;
        },
        admin,
        actorOf,
        async configure(values = {}) {
          const current = await settings.settings.get(admin, 'brapi.client');
          await settings.settings.update(admin, 'brapi.client', {
            version: current.version,
            values: { baseUrl: mock.url, ...values },
          });
        },
        async setToken(value) {
          await settings.secrets.set(admin, TOKEN_SECRET, value);
        },
        async deliver() {
          await kernel.dispatcher.dispatchOnce();
        },
      };
      if (startOptions.token !== '') {
        await started.configure();
        await started.setToken(startOptions.token ?? MOCK_TOKEN);
        await started.offerMock();
      }
      return started;
    },
  };
}
