// The path every request takes (DivPortal ADR-0004, sections 2, 6 and 7): settings → cache → single flight →
// per-process semaphore → shared budget → transport → envelope → cache. Retries only a 429 or 503 that names a wait,
// and only reads. The log line names the call, the status, the duration and whether the cache answered; never a URL
// with its query, a header, a body or the token.
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { Logger } from '@divportal/kernel';
import type { BrapiClientSettings } from '../settings-schema.ts';
import { normaliseBaseUrl } from '../settings-schema.ts';
import { cacheKey, canonicalJson, entityOf, normaliseQuery, type CacheStore } from './cache.ts';
import { envelopeSchema, reportsError, type Envelope } from './envelope.ts';
import { BrapiError } from './errors.ts';
import { createSemaphore, sleep, type Budget } from './limiter.ts';
import type { Transport } from './transport.ts';

/** How often a 429 or 503 is retried after the wait it named. */
export const MAX_RETRIES = 3;

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  /** Values of the path parameters of the call (`{ studyDbId: 'abc' }`). */
  path?: Readonly<Record<string, string | number>>;
  query?: Readonly<Record<string, QueryValue>>;
  /** The body of a search `POST`. */
  body?: unknown;
  signal?: AbortSignal;
  /** Overrides the setting `maxWaitSeconds` (a job may wait longer than a page). */
  maxWaitSeconds?: number;
  /** Never read or write the cache (a search poll, `/serverinfo`). */
  noCache?: boolean;
}

export interface BrapiAnswer {
  status: 200 | 202;
  envelope: Envelope;
  /** Whether the cache answered. */
  cached: boolean;
}

export interface RequestDeps {
  settings: () => Promise<BrapiClientSettings>;
  transport: Transport;
  budget: Budget;
  cache: CacheStore;
  log: Logger;
  now?: () => number;
}

/** `studies/{studyDbId}` with `{ studyDbId: 'a b' }` → `studies/a%20b`. A missing parameter is a programming error. */
export function fillPath(service: string, values: Readonly<Record<string, string | number>> = {}) {
  return service.replace(/\{([^}]+)\}/g, (_match, name: string) => {
    const value = values[name];
    if (value === undefined || value === '')
      throw new TypeError(`brapi.client: no value for {${name}} of ${service}`);
    return encodeURIComponent(String(value));
  });
}

export function createRequests(deps: RequestDeps) {
  const now = deps.now ?? Date.now;
  let concurrency = 4;
  const semaphore = createSemaphore(() => concurrency);
  const inFlight = new Map<string, Promise<BrapiAnswer>>();

  async function send(
    call: BrapiCall,
    baseUrl: string,
    settings: BrapiClientSettings,
    request: {
      path: string;
      query: [string, string][];
      body: string | undefined;
      signal: AbortSignal | undefined;
    },
    maxWaitSeconds: number,
  ): Promise<{ status: number; json: string }> {
    const deadline = now() + maxWaitSeconds * 1000;
    const wait = async (ms: number) => {
      if (now() + ms > deadline) throw new BrapiError('busy', { call });
      await sleep(ms, request.signal);
    };
    for (let attempt = 1; ; attempt += 1) {
      const release = await semaphore.acquire();
      let response;
      try {
        for (;;) {
          const taken = await deps.budget.take(baseUrl, settings.rate);
          if (taken.taken) break;
          await wait(taken.waitMs);
        }
        const started = now();
        response = await deps.transport.send(baseUrl, {
          method: call.method as 'GET' | 'POST',
          path: request.path,
          query: request.query,
          ...(request.body === undefined ? {} : { body: request.body }),
          timeoutMs: settings.timeoutSeconds * 1000,
          ...(request.signal ? { signal: request.signal } : {}),
        });
        deps.log.debug(
          {
            call: `${call.method} ${call.service}`,
            status: response.status,
            ms: now() - started,
            attempt,
            cache: 'miss',
          },
          'brapi request',
        );
      } catch (error) {
        if (error instanceof BrapiError && error.call === undefined)
          throw new BrapiError(error.kind, { call });
        throw error;
      } finally {
        release();
      }
      const { status, retryAfterSeconds } = response;
      if ((status === 429 || status === 503) && retryAfterSeconds !== undefined) {
        // Every process waits, not only this one.
        await deps.budget.pause(baseUrl, retryAfterSeconds);
        if (attempt > MAX_RETRIES)
          throw new BrapiError('busy', { call, status, retryAfterSeconds });
        await wait(retryAfterSeconds * 1000).catch((error: unknown) => {
          if (error instanceof BrapiError)
            throw new BrapiError('busy', { call, status, retryAfterSeconds });
          throw error;
        });
        continue;
      }
      if (status >= 300 && status < 400) throw new BrapiError('redirect', { call, status });
      if (status !== 200 && status !== 202) throw new BrapiError('http', { call, status });
      return { status, json: response.body.toString('utf8') };
    }
  }

  function parse(call: BrapiCall, json: string): Envelope {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      throw new BrapiError('invalid-response', { call });
    }
    const parsed = envelopeSchema.safeParse(value);
    if (!parsed.success) throw new BrapiError('invalid-response', { call });
    return parsed.data;
  }

  return {
    /**
     * One request of `call`. Answers a `200` (from the cache or the server) or, for a search, a `202`. Any other
     * outcome is a `BrapiError`. Who may make the call is decided before this (the consumer view).
     */
    async request(call: BrapiCall, options: RequestOptions = {}): Promise<BrapiAnswer> {
      const settings = await deps.settings();
      concurrency = settings.concurrency;
      if (!settings.baseUrl) throw new BrapiError('not-configured', { call });
      const baseUrl = normaliseBaseUrl(settings.baseUrl);
      const path = fillPath(call.service, options.path);
      const query = normaliseQuery(options.query ?? {});
      const body = options.body === undefined ? undefined : canonicalJson(options.body);
      const entity = entityOf(call.service);
      const ttl = settings.cacheTtlSeconds[entity] ?? settings.cacheTtlSeconds.default ?? 0;
      const cacheable = !options.noCache && ttl > 0;
      const key = cacheKey({
        baseUrl,
        method: call.method,
        path,
        query,
        ...(body === undefined ? {} : { body }),
      });

      if (cacheable) {
        const hit = await deps.cache.get(key);
        if (hit !== undefined) {
          deps.log.debug({ call: `${call.method} ${call.service}`, cache: 'hit' }, 'brapi request');
          return { status: 200, envelope: parse(call, hit), cached: true };
        }
      }

      const pending = inFlight.get(key);
      if (pending) return pending;
      const work = (async (): Promise<BrapiAnswer> => {
        const { status, json } = await send(
          call,
          baseUrl,
          settings,
          { path, query, body, signal: options.signal },
          options.maxWaitSeconds ?? settings.maxWaitSeconds,
        );
        const envelope = parse(call, json);
        if (status === 200 && cacheable && !reportsError(envelope)) {
          await deps.cache.put(key, { baseUrl, entity, json, ttlSeconds: ttl });
        }
        return { status: status as 200 | 202, envelope, cached: false };
      })();
      inFlight.set(key, work);
      try {
        return await work;
      } finally {
        inFlight.delete(key);
      }
    },

    /** Requests open in this process (for the concurrency test). */
    get active() {
      return semaphore.active;
    },
  };
}

export type Requests = ReturnType<typeof createRequests>;
