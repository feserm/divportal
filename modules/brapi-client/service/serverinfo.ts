// The `/serverinfo` of the BrAPI server (DivPortal ADR-0004, section 8): read by a job and by the operator's
// re-check, stored per base URL, and answered to the kernel as the capability source. The stored row keeps the
// last good answer when a read fails; only the row of the current base URL counts, so a new base URL fails
// closed until its own `/serverinfo` has been read.
import { DomainError, z, type Actor } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { AuthzService } from '@divportal/core-authz/public';
import type { CapabilityAnswer, Db, Logger, ServerCall } from '@divportal/kernel';
import { eq, ne } from 'drizzle-orm';
import { serverinfo } from '../db/schema.ts';
import { normaliseBaseUrl, type BrapiClientSettings } from '../settings-schema.ts';
import { BrapiError } from './errors.ts';
import type { createRequests } from './requests.ts';

export const PERMISSION_STATUS_READ = 'brapi.client.status.read';
export const PERMISSION_CHECK = 'brapi.client.check';

export const SERVERINFO_CALL: BrapiCall = { service: 'serverinfo', method: 'GET' };
/**
 * Within this time after the last read (`checked_at`, across processes), a re-check answers what is stored without
 * asking the server again: the answer is fresh, and many clicks never spend the shared token's budget.
 */
export const CHECK_COOLDOWN_SECONDS = 10;
/** How long the operator's re-check waits for the server before it answers. */
export const CHECK_TIMEOUT_SECONDS = 15;

/** What the server sends; anything else in an entry is ignored. A malformed answer is not stored. */
const serverinfoResult = z.looseObject({
  serverName: z.string().max(500).nullish(),
  calls: z
    .array(
      z.looseObject({
        service: z.string().min(1).max(500),
        methods: z.array(z.string().max(20)).max(20),
        versions: z.array(z.string().max(20)).max(50).nullish(),
      }),
    )
    .max(5000),
});

export interface ServerinfoStatus {
  /** The current base URL, normalised; `null` when none is set. */
  baseUrl: string | null;
  /** Whether the token secret is stored. Never the token. */
  tokenSet: boolean;
  serverName: string | null;
  /** The calls of the last good answer; `null` while there is none for this base URL. */
  calls: ServerCall[] | null;
  takenAt: Date | null;
  checkedAt: Date | null;
  /** The last attempt's failure, `null` when it succeeded or none was made. Never a body or the token. */
  lastError: { kind: string; status: number | null } | null;
}

export interface ServerinfoDeps {
  db: Db;
  requests: Pick<ReturnType<typeof createRequests>, 'request'>;
  settings: () => Promise<BrapiClientSettings>;
  tokenSet: () => Promise<boolean>;
  /** Whether the operator has this module switched on (an off module answers nothing). */
  enabled: () => Promise<boolean>;
  authz: Pick<AuthzService, 'require'>;
  /** `ctx.capabilities.refresh()`: this process forgets its snapshot after a read. */
  refresh: () => void;
  log: Logger;
  now?: () => Date;
}

export function createServerinfo(deps: ServerinfoDeps) {
  const now = deps.now ?? (() => new Date());

  const baseUrlOf = async () => {
    const { baseUrl } = await deps.settings();
    return baseUrl ? normaliseBaseUrl(baseUrl) : undefined;
  };

  async function rowOf(baseUrl: string) {
    const [row] = await deps.db.select().from(serverinfo).where(eq(serverinfo.baseUrl, baseUrl));
    return row;
  }

  /** Reads `/serverinfo` once and stores the result; a failure keeps the last good answer. */
  /** The job's summary: whether an answer was stored, and how many calls or why not. */
  async function read(
    options: { signal?: AbortSignal; maxWaitSeconds?: number } = {},
  ): Promise<Record<string, string | number | boolean>> {
    const baseUrl = await baseUrlOf();
    if (!baseUrl) return { stored: false, reason: 'not-configured' };
    const checkedAt = now();
    try {
      const answer = await deps.requests.request(SERVERINFO_CALL, { ...options, noCache: true });
      const parsed = serverinfoResult.safeParse(answer.envelope.result);
      if (answer.status !== 200 || !parsed.success) {
        throw new BrapiError('invalid-response', { call: SERVERINFO_CALL, status: answer.status });
      }
      const calls: ServerCall[] = parsed.data.calls.map((call) => ({
        service: call.service,
        methods: call.methods,
        ...(call.versions ? { versions: call.versions } : {}),
      }));
      const values = {
        calls,
        serverName: parsed.data.serverName ?? null,
        takenAt: checkedAt,
        checkedAt,
        lastError: null,
        lastStatus: null,
      };
      await deps.db
        .insert(serverinfo)
        .values({ baseUrl, ...values })
        .onConflictDoUpdate({ target: serverinfo.baseUrl, set: values });
      deps.log.info({ calls: calls.length }, 'brapi serverinfo read');
      return { stored: true, calls: calls.length };
    } catch (error) {
      if (!(error instanceof BrapiError)) throw error;
      // Only the kind and the status: an error never carries a body or the token (ADR-0004, section 2).
      const failure = { checkedAt, lastError: error.kind, lastStatus: error.status ?? null };
      await deps.db
        .insert(serverinfo)
        .values({ baseUrl, ...failure })
        .onConflictDoUpdate({ target: serverinfo.baseUrl, set: failure });
      deps.log.warn(
        { kind: error.kind, status: error.status },
        'brapi serverinfo could not be read; the last good answer applies',
      );
      return { stored: false, reason: error.kind };
    } finally {
      deps.refresh();
    }
  }

  return {
    read,

    /** The capability source: the last good answer of the current base URL, or `undefined` (fail closed). */
    async answer(): Promise<CapabilityAnswer | undefined> {
      const baseUrl = await baseUrlOf();
      if (!baseUrl || !(await deps.enabled())) return undefined;
      const row = await rowOf(baseUrl);
      if (!row?.calls || !row.takenAt) return undefined;
      return { calls: row.calls, takenAt: row.takenAt, source: baseUrl };
    },

    /** Deletes the rows of every other base URL (after a change of the setting). */
    async forgetOthers(): Promise<number> {
      const baseUrl = await baseUrlOf();
      const removed = await deps.db
        .delete(serverinfo)
        .where(baseUrl ? ne(serverinfo.baseUrl, baseUrl) : undefined)
        .returning({ baseUrl: serverinfo.baseUrl });
      deps.refresh();
      return removed.length;
    },

    async status(actor: Actor): Promise<ServerinfoStatus> {
      await deps.authz.require(actor, PERMISSION_STATUS_READ);
      const baseUrl = await baseUrlOf();
      const row = baseUrl ? await rowOf(baseUrl) : undefined;
      return {
        baseUrl: baseUrl ?? null,
        tokenSet: await deps.tokenSet(),
        serverName: row?.serverName ?? null,
        calls: row?.calls ?? null,
        takenAt: row?.takenAt ?? null,
        checkedAt: row?.checkedAt ?? null,
        lastError: row?.lastError ? { kind: row.lastError, status: row.lastStatus ?? null } : null,
      };
    },

    /** The operator's re-check: reads now (unless it was read within `CHECK_COOLDOWN_SECONDS`) and answers the status. */
    async check(actor: Actor): Promise<ServerinfoStatus> {
      await deps.authz.require(actor, PERMISSION_CHECK);
      const baseUrl = await baseUrlOf();
      if (!baseUrl) {
        throw new DomainError(409, 'Conflict', 'No BrAPI base URL is set.');
      }
      const last = (await rowOf(baseUrl))?.checkedAt;
      const since = last ? (now().getTime() - last.getTime()) / 1000 : Infinity;
      if (since >= CHECK_COOLDOWN_SECONDS) {
        await read({
          signal: AbortSignal.timeout(CHECK_TIMEOUT_SECONDS * 1000),
          maxWaitSeconds: CHECK_TIMEOUT_SECONDS,
        });
      }
      return this.status(actor);
    },
  };
}

export type Serverinfo = ReturnType<typeof createServerinfo>;
