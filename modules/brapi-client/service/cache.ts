// The Postgres response cache (DivPortal ADR-0004, section 7). The key is a SHA-256 of the base URL, the method, the
// path with its parameters filled in, the sorted query and, for a search, the hash of the canonical body. The token is
// not part of the key: a token change empties the cache instead.
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { sql } from 'drizzle-orm';
import type { Db } from '@divportal/kernel';

/** An answer larger than this (compressed) is never stored. */
export const MAX_ENTRY_BYTES = 8 * 1024 * 1024;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * JSON with object keys sorted, and `null`, `undefined` and empty lists left out at every level: two bodies that ask
 * the same thing get the same text (an empty filter field filters nothing).
 */
export function canonicalJson(value: unknown): string {
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean);
    if (v !== null && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(v).sort()) {
        const item = (v as Record<string, unknown>)[key];
        if (item === null || item === undefined) continue;
        if (Array.isArray(item) && item.length === 0) continue;
        out[key] = clean(item);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(clean(value) ?? null);
}

/** The query as it is sent and keyed: sorted by name, then value, empty values left out. */
export function normaliseQuery(
  query: Readonly<Record<string, string | number | boolean | null | undefined>>,
): [string, string][] {
  return Object.entries(query)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([name, value]): [string, string] => [name, String(value)])
    .sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a < b ? -1 : 1));
}

/** The entity of a path: its first segment, or the one after `search/` (`search/germplasm` → `germplasm`). */
export function entityOf(path: string): string {
  const [first, second] = path.replace(/^\/+/, '').split('/');
  return first === 'search' && second ? second : first!;
}

export interface CacheKeyInput {
  baseUrl: string;
  method: string;
  /** The path with its parameters filled in, as sent. */
  path: string;
  query: readonly (readonly [string, string])[];
  /** The canonical JSON body of a search. */
  body?: string;
}

export function cacheKey(input: CacheKeyInput): string {
  return sha256(
    JSON.stringify([
      input.baseUrl.replace(/\/+$/, ''),
      input.method.toUpperCase(),
      input.path.replace(/^\/+|\/+$/g, ''),
      input.query,
      input.body === undefined ? null : sha256(input.body),
    ]),
  );
}

export function createCacheStore(db: Db) {
  return {
    /** The stored JSON text, or `undefined` when there is none or it has expired. */
    async get(key: string): Promise<string | undefined> {
      const { rows } = await db.execute<{ body: Buffer }>(
        sql`select body from brapi_client_cache where key = ${key} and expires_at > now()`,
      );
      const row = rows[0];
      return row ? gunzipSync(row.body).toString('utf8') : undefined;
    },

    /** Stores an answer for `ttlSeconds`. Returns false when it is too large to keep. */
    async put(
      key: string,
      entry: { baseUrl: string; entity: string; json: string; ttlSeconds: number },
    ): Promise<boolean> {
      const body = gzipSync(entry.json);
      if (body.length > MAX_ENTRY_BYTES) return false;
      await db.execute(sql`
        insert into brapi_client_cache (key, base_url, entity, body, bytes, created_at, expires_at)
        values (${key}, ${entry.baseUrl}, ${entry.entity}, ${body}, ${body.length}, now(),
                now() + ${entry.ttlSeconds} * interval '1 second')
        on conflict (key) do update set body = excluded.body, bytes = excluded.bytes,
          created_at = excluded.created_at, expires_at = excluded.expires_at`);
      return true;
    },

    /** Removes every answer: after a token change, a new token may see other data. */
    async purge(): Promise<number> {
      const result = await db.execute(sql`delete from brapi_client_cache`);
      return result.rowCount ?? 0;
    },

    /**
     * The clean-up job: removes expired answers and those of other base URLs, then the oldest until the table holds
     * at most `maxBytes`.
     */
    async prune(currentBaseUrl: string | undefined, maxBytes: number) {
      const expired = await db.execute(
        sql`delete from brapi_client_cache where expires_at <= now() or base_url is distinct from ${currentBaseUrl ?? null}`,
      );
      const oversize = await db.execute(sql`
        delete from brapi_client_cache where key in (
          select key from (
            select key, sum(bytes) over (order by created_at desc, key) as running from brapi_client_cache
          ) ranked where running > ${maxBytes}
        )`);
      return { expired: expired.rowCount ?? 0, oversize: oversize.rowCount ?? 0 };
    },
  };
}

export type CacheStore = ReturnType<typeof createCacheStore>;
