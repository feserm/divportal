// The internal routes of brapi.client (DivPortal ADR-0004, section 8): the operator's status of the BrAPI server
// and the re-check. Thin: one service call, the result mapped field by field. Neither carries the token: the
// status says only whether it is set.
import { createRoute, z, type AppEnv, type RouteHandler } from '@divportal/contracts';
import type { RouteRegistrar } from '@divportal/kernel';
import {
  PERMISSION_CHECK,
  PERMISSION_STATUS_READ,
  type Serverinfo,
  type ServerinfoStatus,
} from './service/serverinfo.ts';

const statusSchema = z
  .object({
    baseUrl: z.string().nullable().describe('The configured base URL, normalised.'),
    tokenSet: z.boolean().describe('Whether the token is stored. The token itself is never sent.'),
    serverName: z.string().nullable().describe('The `serverName` of the last good `/serverinfo`.'),
    calls: z
      .array(
        z.object({
          service: z.string(),
          methods: z.array(z.string()),
          versions: z.array(z.string()).optional(),
        }),
      )
      .nullable()
      .describe('The calls of the last good `/serverinfo` of this base URL; `null` while none.'),
    takenAt: z.iso.datetime().nullable().describe('When the last good `/serverinfo` was read.'),
    checkedAt: z.iso.datetime().nullable().describe('When the server was last asked.'),
    lastError: z
      .object({ kind: z.string(), status: z.number().int().nullable() })
      .nullable()
      .describe('Why the last attempt failed; `null` when it succeeded.'),
  })
  .openapi('BrapiStatus');

const ok = (description: string) => ({
  description,
  content: { 'application/json': { schema: statusSchema } },
});

export const statusRoute = createRoute({
  method: 'get',
  path: '/brapi/status',
  permission: PERMISSION_STATUS_READ,
  responses: { 200: ok('The BrAPI server as last checked.') },
});

export const checkRoute = createRoute({
  method: 'post',
  path: '/brapi/serverinfo/check',
  permission: PERMISSION_CHECK,
  audit: true,
  rateLimit: 'strict',
  responses: {
    200: ok(
      'The server was asked for its `/serverinfo`, unless it was asked in the last 10 seconds (then the stored answer). A failure is in `lastError`; the last good answer stays.',
    ),
    409: { description: 'No base URL is set.' },
  },
});

/** Field by field on purpose: a column added later is not exposed by accident. */
const statusView = (status: ServerinfoStatus) => ({
  baseUrl: status.baseUrl,
  tokenSet: status.tokenSet,
  serverName: status.serverName,
  calls:
    status.calls?.map((call) => ({
      service: call.service,
      methods: [...call.methods],
      ...(call.versions ? { versions: [...call.versions] } : {}),
    })) ?? null,
  takenAt: status.takenAt?.toISOString() ?? null,
  checkedAt: status.checkedAt?.toISOString() ?? null,
  lastError: status.lastError,
});

export function registerBrapiRoutes(r: RouteRegistrar, serverinfo: () => Serverinfo) {
  r.internal(statusRoute, (async (c) => {
    return c.json(statusView(await serverinfo().status(c.get('actor'))), 200);
  }) satisfies RouteHandler<typeof statusRoute, AppEnv>);

  r.internal(checkRoute, (async (c) => {
    return c.json(statusView(await serverinfo().check(c.get('actor'))), 200);
  }) satisfies RouteHandler<typeof checkRoute, AppEnv>);
}
