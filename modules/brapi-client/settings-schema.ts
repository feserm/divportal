// The settings of brapi.client (DivPortal ADR-0004, section 9). Nothing secret lives here: the token is the secret
// `brapi.client.token` in the secrets store of core.settings.
import { z } from '@divportal/contracts';
import { BRAPI_ENTITIES } from './generated/spec-index.ts';
import { QUIRKS } from './service/quirks.ts';

/** The secret that holds the BrAPI token. */
export const TOKEN_SECRET = 'brapi.client.token';

/**
 * The syntax of a base URL: `http(s)`, no user info, query or fragment, and a path that ends in `/brapi/v2` (the
 * spec's server URL). Whether `http` and the host's addresses are allowed depends on the deployment
 * (`BRAPI_PRIVATE_HOSTS`) and is checked on save by the module's `settings.check` and on every connection.
 */
export function baseUrlProblem(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'Enter an absolute address such as https://brapi.example.org/brapi/v2.';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return 'The address must start with https://.';
  if (url.username || url.password) return 'The address must not contain a user name or password.';
  if (url.search || url.hash || value.includes('?') || value.includes('#'))
    return 'The address must not contain a query or a fragment.';
  if (!/\/brapi\/v2$/.test(url.pathname.replace(/\/+$/, '')))
    return 'The address must end in /brapi/v2, the root of a BrAPI 2 server.';
  return undefined;
}

/** The base URL as the client uses it: no trailing slash. */
export const normaliseBaseUrl = (value: string): string => value.trim().replace(/\/+$/, '');

const baseUrl = z
  .string()
  .trim()
  .max(2048)
  .superRefine((value, context) => {
    const problem = baseUrlProblem(value);
    if (problem) context.addIssue({ code: 'custom', message: problem });
  });

const entity = z.string().refine((name) => name === 'default' || BRAPI_ENTITIES.includes(name), {
  message: 'Use "default" or an entity name of BrAPI 2.1, such as "studies" or "observations".',
});

const pageSize = z.number().int().min(1).max(10_000);

/** The page sizes of the entities read in bulk (DivPortal ADR-0009, section 2): 10,000 rows of MIRA are about 640 kB gzipped. */
export const DEFAULT_PAGE_SIZES: Readonly<Record<string, number>> = {
  observations: 10_000,
  observationunits: 10_000,
};

const quirkShape = Object.fromEntries(
  QUIRKS.map((quirk) => [
    quirk.name,
    z.boolean().default(false).meta({ title: quirk.name, description: quirk.description }),
  ]),
);

export const settingsSchema = z.strictObject({
  baseUrl: baseUrl.optional().meta({
    title: 'BrAPI base URL',
    description:
      'The root of the BrAPI 2 server, ending in /brapi/v2, for example https://mira.example.org/my-arc/brapi/v2. The token is set separately and never shown.',
  }),
  pageSize: pageSize.default(1000).meta({
    title: 'Page size',
    description: 'Records asked for per request. Large pages need fewer requests.',
    group: 'Paging',
  }),
  pageSizes: z
    .record(
      entity.refine((name) => name !== 'default', { message: 'Name an entity.' }),
      pageSize,
    )
    .default({ ...DEFAULT_PAGE_SIZES })
    .meta({
      title: 'Page size per entity',
      description:
        'Records asked for per request for one entity, in place of the page size above; observations and observation units are read in pages of 10,000 by default. A server that answers smaller pages is followed.',
      group: 'Paging',
    }),
  maxPages: z.number().int().min(1).max(100_000).default(1000).meta({
    title: 'Most pages per read',
    description: 'A read that would need more pages stops with an error instead of going on.',
    group: 'Paging',
  }),
  concurrency: z.number().int().min(1).max(32).default(4).meta({
    title: 'Requests at once (per process)',
    description:
      'How many requests one server process has open at the same time (the web process and the worker each).',
    group: 'Limits',
  }),
  rate: z
    .strictObject({
      perMinute: z.number().int().min(1).max(6000).default(50).meta({
        title: 'Requests per minute',
        description:
          'Shared by every server process (web and worker), because all of them use the same token. Keep it under the limit of the BrAPI server.',
      }),
      burst: z.number().int().min(1).max(100).default(5).meta({
        title: 'Burst',
        description: 'Requests that may go at once after a quiet time.',
      }),
    })
    .default({ perMinute: 50, burst: 5 })
    .meta({ title: 'Request rate', group: 'Limits' }),
  timeoutSeconds: z.number().int().min(1).max(120).default(30).meta({
    title: 'Timeout (seconds)',
    description: 'The longest one request may take.',
    group: 'Limits',
  }),
  maxWaitSeconds: z.number().int().min(1).max(300).default(20).meta({
    title: 'Longest wait for the limit (seconds)',
    description:
      'How long a page waits when the request budget is used up or the server asked to wait. After that it shows that the server is busy.',
    group: 'Limits',
  }),
  cacheTtlSeconds: z
    .record(
      entity,
      z
        .number()
        .int()
        .min(0)
        .max(30 * 24 * 3600),
    )
    .default({ default: 3600 })
    .meta({
      title: 'Cache lifetimes (seconds)',
      description:
        'How long an answer is reused, per entity ("default" for the rest). 0 turns the cache off for that entity.',
      group: 'Cache',
    }),
  cacheMaxMegabytes: z.number().int().min(1).max(100_000).default(512).meta({
    title: 'Largest cache (MB)',
    description: 'The oldest answers are removed above this size.',
    group: 'Cache',
  }),
  quirks: z
    .strictObject(quirkShape)
    .default(Object.fromEntries(QUIRKS.map((quirk) => [quirk.name, false])) as never)
    .meta({
      title: 'Quirks',
      description:
        'Workarounds for documented deviations of a BrAPI server from the specification. All are off unless a server needs one.',
      group: 'Quirks',
    }),
});

export type BrapiClientSettings = z.output<typeof settingsSchema>;
