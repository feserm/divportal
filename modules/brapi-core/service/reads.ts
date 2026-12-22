// How brapi.core reads BrAPI (DivPortal ADR-0005, sections 2, 3 and 9): whole lists through `brapi.client`, bounded by
// the setting `catalogueLimit`, and kept parsed in the process for a short time so a list request does not parse the
// same thousands of objects again. `brapi.client` is the cache; this is only a memo of it.
import { DomainError, NotFound } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import { BrapiError, type BrapiClient } from '@divportal/brapi-client/public';

/** The largest page brapi.core asks for (the client lowers it to its own setting). */
export const READ_PAGE_SIZE = 1000;
/** How long a parsed whole list is kept in the process. */
export const MEMO_MS = 30_000;

export const BRAPI_BUSY = 'brapi-busy';
export const BRAPI_UNAVAILABLE = 'brapi-unavailable';
export const BRAPI_LIST_TOO_LARGE = 'brapi-list-too-large';

/** The list has more rows than the setting `catalogueLimit`: said, never cut (ADR-0005, section 2). */
export class ListTooLarge extends DomainError {
  constructor(entity: string, limit: number) {
    super(
      409,
      'Conflict',
      `The BrAPI server has more ${entity} than this instance lists (${limit}). An administrator can raise the limit in the settings of brapi.core.`,
      undefined,
      BRAPI_LIST_TOO_LARGE,
    );
  }
}

/**
 * A `BrapiError` as the problem a route answers (ADR-0005, section 9): `busy` is a 503 with `Retry-After`; a call that
 * is not offered or not declared is the 404 of the module gate (the module is about to be gated); anything else is a
 * 502 that names the kind and nothing of the server's answer. Never a 500.
 */
export function problemOf(error: unknown): unknown {
  if (!(error instanceof BrapiError)) return error;
  if (error.kind === 'busy') {
    const problem = new DomainError(
      503,
      'Service Unavailable',
      'The BrAPI server is busy. Try again in a moment.',
      undefined,
      BRAPI_BUSY,
    );
    problem.retryAfterSeconds = Math.max(1, Math.ceil(error.retryAfterSeconds ?? 10));
    return problem;
  }
  if (error.kind === 'not-offered' || error.kind === 'not-declared') return new NotFound();
  return new DomainError(
    502,
    'Bad Gateway',
    `The BrAPI server cannot be reached right now (${error.kind}).`,
    undefined,
    BRAPI_UNAVAILABLE,
  );
}

/** Runs `work`, answering a BrAPI failure as its problem. */
export async function asProblem<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw problemOf(error);
  }
}

export interface Reads {
  /** Every item of a list call, at most `limit` of them; more is `ListTooLarge`. */
  all(
    call: BrapiCall,
    entity: string,
    query?: Readonly<Record<string, string>>,
  ): Promise<unknown[]>;
  /** Forgets every parsed list (a new token or base URL). */
  forget(): void;
}

export function createReads(deps: {
  client: () => BrapiClient;
  limit: () => Promise<number>;
  memoMs?: number;
  now?: () => number;
}): Reads {
  const memoMs = deps.memoMs ?? MEMO_MS;
  const now = deps.now ?? Date.now;
  const memo = new Map<string, { at: number; items: Promise<unknown[]> }>();

  async function read(
    call: BrapiCall,
    entity: string,
    query: Readonly<Record<string, string>>,
  ): Promise<unknown[]> {
    const limit = await deps.limit();
    const items: unknown[] = [];
    for await (const page of deps.client().pages(call, { pageSize: READ_PAGE_SIZE, query })) {
      const total = page.pagination?.totalCount;
      if ((typeof total === 'number' && total > limit) || items.length + page.data.length > limit)
        throw new ListTooLarge(entity, limit);
      items.push(...page.data);
    }
    return items;
  }

  return {
    async all(call, entity, query = {}) {
      const key = JSON.stringify([call.service, call.method, query]);
      const kept = memo.get(key);
      if (kept && now() - kept.at < memoMs) return kept.items;
      const items = read(call, entity, query);
      if (memoMs > 0) {
        memo.set(key, { at: now(), items });
        // A failure is not kept: the next request asks again.
        items.catch(() => memo.delete(key));
      }
      return items;
    },
    forget() {
      memo.clear();
    },
  };
}
