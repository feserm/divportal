import type { SettingsCheckContribution } from '@divportal/core-settings/public';
import {
  defineModule,
  MODULE_SWITCH_REGISTRY,
  type ModuleSwitchStore,
  type ServiceConsumer,
} from '@divportal/kernel';
import { registerBrapiRoutes } from './routes.ts';
import {
  checkTarget,
  parsePrivateHosts,
  PRIVATE_HOSTS_ENV,
  systemResolve,
  type Resolve,
} from './service/address-policy.ts';
import { createCacheStore } from './service/cache.ts';
import { createClient, type BrapiClient } from './service/client.ts';
import { BrapiError } from './service/errors.ts';
import { createBudget } from './service/limiter.ts';
import { createRequests } from './service/requests.ts';
import {
  createServerinfo,
  PERMISSION_CHECK,
  PERMISSION_STATUS_READ,
  type Serverinfo,
} from './service/serverinfo.ts';
import { createTransport } from './service/transport.ts';
import {
  baseUrlProblem,
  normaliseBaseUrl,
  settingsSchema,
  TOKEN_SECRET,
  type BrapiClientSettings,
} from './settings-schema.ts';
import { BRAPI_NAV, BRAPI_ROUTES, BRAPI_WIDGETS } from './ui/routes.ts';

export { settingsSchema, TOKEN_SECRET, type BrapiClientSettings } from './settings-schema.ts';

export const MODULE_ID = 'brapi.client';
export const SERVERINFO_JOB = 'brapi.client.serverinfo';

/** How long one process keeps the token it read (the bound of settings too); a change of the secret clears it. */
export const TOKEN_CACHE_MS = 5_000;

export interface BrapiClientModuleOptions {
  /** The environment (`BRAPI_PRIVATE_HOSTS`). Default: `process.env`. */
  env?: Record<string, string | undefined>;
  /** Resolves a host name to its addresses. Default: the system resolver. */
  resolve?: Resolve;
  now?: () => number;
}

/** The service of the module itself, for its routes, jobs and tests. Other modules get a `BrapiClient` view. */
export interface BrapiClientInternals {
  requests: ReturnType<typeof createRequests>;
  cache: ReturnType<typeof createCacheStore>;
  settings: () => Promise<BrapiClientSettings>;
  /** `/serverinfo`: the job, the capability source, the status and the re-check. */
  serverinfo: Serverinfo;
  /** The view a module with this id and declaration would get (tests use it for fixture consumers). */
  viewFor(consumer: ServiceConsumer): BrapiClient;
  /** Forgets the token this process read. */
  forgetToken(): void;
}

export function createBrapiClientModule(options: BrapiClientModuleOptions = {}) {
  const env = options.env ?? process.env;
  const resolve = options.resolve ?? systemResolve;
  // A bad entry stops the start, with the entry named: never silently allow nothing or everything.
  const policy = parsePrivateHosts(env[PRIVATE_HOSTS_ENV]);

  // The jobs and handlers are fixed in the manifest and reach the service through this closure.
  let service: BrapiClientInternals | undefined;
  const current = (): BrapiClientInternals => {
    if (!service) throw new Error('brapi.client: the service is not ready');
    return service;
  };

  /** The settings check of the base URL (on save): its addresses must be allowed by the deployment. */
  const baseUrlCheck: SettingsCheckContribution = {
    module: MODULE_ID,
    check: async (values, before) => {
      const next = (values as { baseUrl?: string }).baseUrl;
      const previous = (before as { baseUrl?: string } | undefined)?.baseUrl;
      if (next === undefined || next === previous || baseUrlProblem(next)) return [];
      try {
        await checkTarget(new URL(normaliseBaseUrl(next)), policy, resolve);
        return [];
      } catch (error) {
        if (!(error instanceof BrapiError)) throw error;
        return [
          {
            path: 'baseUrl',
            message:
              error.kind === 'network'
                ? 'The host name of this address does not resolve.'
                : `This address is not allowed: it must use https, and a private or internal address must be listed by the deployment in ${PRIVATE_HOSTS_ENV}.`,
          },
        ];
      }
    },
  };

  return defineModule<
    BrapiClientInternals,
    'core.authz' | 'core.settings',
    never,
    BrapiClientSettings
  >({
    id: MODULE_ID,
    displayName: 'BrAPI client',
    version: '0.1.0',
    env: {
      [PRIVATE_HOSTS_ENV]: {
        description:
          'Host names, addresses or CIDR ranges (comma-separated) of BrAPI servers on private or internal addresses, which are refused otherwise. Plain http is allowed only for a listed host on loopback (brapi-mock). Metadata addresses are always refused.',
      },
    },
    permissions: {
      [PERMISSION_STATUS_READ]: {
        description: 'See the BrAPI server: its address, the calls it offers and the last check',
      },
      [PERMISSION_CHECK]: { description: 'Ask the BrAPI server for its calls now' },
    },
    settings: settingsSchema,
    schema: () => import('./db/schema.ts'),
    migrations: new URL('./migrations', import.meta.url),

    jobs: [
      {
        // Reads `/serverinfo` (ADR-0004, section 8); also queued when the base URL or the token changes.
        name: SERVERINFO_JOB,
        schedule: '*/15 * * * *', // every 15 minutes, UTC
        retry: { limit: 2, delaySeconds: 60 },
        timeoutSeconds: 120,
        handler: async () => current().serverinfo.read({ maxWaitSeconds: 60 }),
      },
      {
        name: 'brapi.client.cache-prune',
        schedule: '45 * * * *', // hourly, UTC
        retry: { limit: 2, delaySeconds: 60 },
        timeoutSeconds: 300,
        handler: async () => {
          const service = current();
          const settings = await service.settings();
          return service.cache.prune(
            settings.baseUrl ? normaliseBaseUrl(settings.baseUrl) : undefined,
            settings.cacheMaxMegabytes * 1024 * 1024,
          );
        },
      },
    ],

    events: {
      on: {
        // A new token may see other data (MIRA checks the token owner's access): forget it and every stored answer.
        'settings.secret.changed@1': async (event, ctx) => {
          if ((event.payload as { name?: string }).name !== TOKEN_SECRET) return;
          const service = current();
          service.forgetToken();
          const removed = await service.cache.purge();
          ctx.log.info({ removed }, 'brapi token changed: cache emptied');
          await ctx.jobs.enqueue(SERVERINFO_JOB);
        },
        // A new base URL fails closed: the rows of other addresses go, and its own `/serverinfo` is read.
        'settings.changed@1': async (event, ctx) => {
          const { module, keys } = event.payload as { module?: string; keys?: string[] };
          if (module !== MODULE_ID || !keys?.includes('baseUrl')) return;
          const removed = await current().serverinfo.forgetOthers();
          ctx.log.info({ removed }, 'brapi base URL changed: capabilities forgotten');
          await ctx.jobs.enqueue(SERVERINFO_JOB);
        },
      },
    },

    contributes: {
      'settings.check': [baseUrlCheck],
      // The kernel's one capability source (ADR-0003): the stored `/serverinfo` of the current base URL.
      'kernel.capabilitySource': [{ read: () => current().serverinfo.answer() }],
      'ui.routes': BRAPI_ROUTES,
      'ui.nav': BRAPI_NAV,
      'ui.widget': BRAPI_WIDGETS,
    },

    services: (ctx) => {
      const settingsService = ctx.deps['core.settings'];
      let token: { value: string | undefined; at: number } | undefined;
      const now = options.now ?? Date.now;
      const transport = createTransport({
        policy,
        resolve,
        userAgent: `divportal-brapi-client/${ctx.instance.version}`,
        token: async () => {
          if (token && now() - token.at < TOKEN_CACHE_MS) return token.value;
          token = { value: await settingsService.getSecret(TOKEN_SECRET), at: now() };
          return token.value;
        },
      });
      const settings = () => ctx.settings.get();
      const cache = createCacheStore(ctx.db);
      const requests = createRequests({
        settings,
        transport,
        budget: createBudget(ctx.db),
        cache,
        log: ctx.log,
      });
      const viewFor = (consumer: ServiceConsumer) =>
        createClient({ requests, settings, capabilities: ctx.capabilities }, consumer);
      const serverinfo = createServerinfo({
        db: ctx.db,
        requests,
        settings,
        tokenSet: async () => (await settingsService.getSecret(TOKEN_SECRET)) !== undefined,
        enabled: async () => {
          const store = ctx.registry(MODULE_SWITCH_REGISTRY)[0] as ModuleSwitchStore | undefined;
          return !store || (await store.read()).get(MODULE_ID) !== false;
        },
        authz: ctx.deps['core.authz'],
        refresh: () => ctx.capabilities.refresh(),
        log: ctx.log,
      });
      service = {
        requests,
        cache,
        settings,
        serverinfo,
        viewFor,
        forgetToken: () => {
          token = undefined;
        },
      };
      return service;
    },

    routes: (r) => registerBrapiRoutes(r, () => current().serverinfo),
    ui: () => import('./ui/index.ts'),

    consumerView: (internals, consumer) => internals.viewFor(consumer),
  });
}

export default createBrapiClientModule();
