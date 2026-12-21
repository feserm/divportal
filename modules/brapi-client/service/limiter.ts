// The limits of the shared token (DivPortal ADR-0004, section 6):
//
// - **Rate, across processes:** a token bucket per base URL in `brapi_client_budget`. One statement refills, decides
//   and takes, as the kernel's rate limiter does; the row lock serialises processes and the clock is the database's.
// - **A server's `Retry-After`, across processes:** `paused_until` on the same row. The statement that takes a token
//   refuses while it lies ahead, so every process waits, not only the one that was told.
// - **Concurrency, per process:** a semaphore. A shared concurrency limit would hold a database connection for the
//   length of every request; the server limits a rate, so the rate is what is shared.
import { sql } from 'drizzle-orm';
import type { Db } from '@divportal/kernel';

export interface Rate {
  perMinute: number;
  burst: number;
}

export type TakeResult = { taken: true } | { taken: false; waitMs: number };

export interface Budget {
  /** Takes one request from the shared budget, or says how long to wait before asking again. */
  take(baseUrl: string, rate: Rate): Promise<TakeResult>;
  /** Makes every process wait `seconds` before the next request to this server. */
  pause(baseUrl: string, seconds: number): Promise<void>;
}

export function createBudget(db: Db): Budget {
  return {
    async take(baseUrl, { perMinute, burst }) {
      const perSecond = perMinute / 60;
      const refilled = sql`least(${burst}::float8, b.tokens + greatest(0, extract(epoch from (now() - b.updated_at))) * ${perSecond}::float8)`;
      const paused = sql`(b.paused_until is not null and b.paused_until > now())`;
      const { rows } = await db.execute<{
        tokens: number;
        allowed: boolean;
        pause_ms: number | null;
      }>(sql`
        insert into brapi_client_budget as b (base_url, tokens, allowed, updated_at)
        values (${baseUrl}, greatest(${burst}::float8 - 1, 0), true, now())
        on conflict (base_url) do update set
          tokens = case when not ${paused} and ${refilled} >= 1 then ${refilled} - 1 else ${refilled} end,
          allowed = not ${paused} and ${refilled} >= 1,
          updated_at = now()
        returning tokens, allowed,
          case when paused_until > now() then extract(epoch from (paused_until - now())) * 1000 end as pause_ms`);
      const row = rows[0]!;
      if (row.allowed) return { taken: true };
      const refillMs = Math.max(0, ((1 - row.tokens) / perSecond) * 1000);
      return { taken: false, waitMs: Math.ceil(Math.max(Number(row.pause_ms ?? 0), refillMs, 1)) };
    },

    async pause(baseUrl, seconds) {
      await db.execute(sql`
        insert into brapi_client_budget as b (base_url, tokens, allowed, updated_at, paused_until)
        values (${baseUrl}, 0, false, now(), now() + ${seconds} * interval '1 second')
        on conflict (base_url) do update set
          paused_until = greatest(coalesce(b.paused_until, now()), now() + ${seconds} * interval '1 second')`);
    },
  };
}

/** A counting semaphore for the requests of one process. */
export function createSemaphore(limit: () => number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    while (waiting.length > 0 && active < limit()) {
      active += 1;
      waiting.shift()!();
    }
  };
  return {
    /** Resolves once a slot is free; call the returned function to give it back. */
    async acquire(): Promise<() => void> {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        next();
      });
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active -= 1;
        next();
      };
    },
    get active() {
      return active;
    },
  };
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason as Error);
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason as Error);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
