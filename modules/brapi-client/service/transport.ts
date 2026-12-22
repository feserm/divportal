// One HTTP request to the BrAPI server (DivPortal ADR-0004, section 2): the address is checked and pinned, the token
// goes in `Authorization`, redirects are never followed, and the answer is read up to a size limit. Nothing here logs,
// and no error carries the token, the URL with its query, a header or the body.
import { pinnedRequest, PinnedRequestError } from '@divportal/integrations';
import { checkTarget, type AddressPolicy, type Resolve } from './address-policy.ts';
import { BrapiError } from './errors.ts';

/** The largest body read from the server. */
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
/** The longest wait a server can ask for with `Retry-After`. */
export const MAX_RETRY_AFTER_SECONDS = 300;

export interface TransportRequest {
  method: 'GET' | 'POST';
  /** The service with its path parameters filled in, as the call is named: `studies/abc`, `search/germplasm`. */
  path: string;
  /** Sorted query parameters. */
  query: readonly (readonly [string, string])[];
  /** The JSON body of a search. */
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface TransportResponse {
  status: number;
  /** From `Retry-After` (seconds or an HTTP date), capped; only when the server sent one. */
  retryAfterSeconds?: number;
  body: Buffer;
}

export interface TransportDeps {
  policy: AddressPolicy;
  resolve: Resolve;
  /** The token, read for each request from the secrets store (which caches it). */
  token: () => Promise<string | undefined>;
  userAgent: string;
  now?: () => number;
}

export function parseRetryAfter(
  value: string | string[] | undefined,
  now: number,
): number | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  if (text === undefined || text.trim() === '') return undefined;
  const trimmed = text.trim();
  let seconds: number;
  if (/^\d+$/.test(trimmed)) seconds = Number(trimmed);
  else {
    const at = Date.parse(trimmed);
    if (Number.isNaN(at)) return undefined;
    seconds = Math.ceil((at - now) / 1000);
  }
  return Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(0, seconds));
}

export function createTransport(deps: TransportDeps) {
  const now = deps.now ?? Date.now;
  return {
    async send(baseUrl: string, request: TransportRequest): Promise<TransportResponse> {
      // A public server needs no token (DivPortal ADR-0005, section 11): without one, no Authorization header.
      const token = await deps.token();
      const url = new URL(`${baseUrl}/${request.path}`);
      for (const [name, value] of request.query) url.searchParams.append(name, value);
      const target = await checkTarget(url, deps.policy, deps.resolve);
      try {
        const response = await pinnedRequest(target, {
          method: request.method,
          headers: {
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            accept: 'application/json',
            'user-agent': deps.userAgent,
            ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(request.body === undefined ? {} : { body: request.body }),
          timeoutMs: request.timeoutMs,
          maxResponseBytes: MAX_RESPONSE_BYTES,
          overflow: 'fail',
          ...(request.signal ? { signal: request.signal } : {}),
        });
        const retryAfterSeconds = parseRetryAfter(response.headers['retry-after'], now());
        return {
          status: response.status,
          body: response.body,
          ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
        };
      } catch (error) {
        if (!(error instanceof PinnedRequestError)) throw new BrapiError('network');
        if (error.code === 'too-large') throw new BrapiError('too-large');
        if (error.code === 'network') throw new BrapiError('network');
        throw new BrapiError('timeout');
      }
    },
  };
}

export type Transport = ReturnType<typeof createTransport>;
