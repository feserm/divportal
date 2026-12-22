// One HTTP(S) request to an address that was checked before, for every fetch of a URL the server did not write itself:
// the webhook of core.notifications and the BrAPI client (DivPortal ADR-0004, section 2). It moved here from the webhook
// so both use one implementation.
//
// - The connection goes to `target.address` through a custom `lookup`, so no second lookup (DNS rebinding) happens; SNI
//   and `Host` keep the name.
// - Redirects are never followed: a `3xx` comes back as a status like any other, and the caller refuses it.
// - One connection per request (`agent: false`), never reused for another target.
// - The whole request is limited by `timeoutMs`, and the response body by `maxResponseBytes`: `truncate` stops reading
//   and answers what came, `fail` rejects with `too-large`.
//
// Errors carry a code, never the URL, a header or the body.
import http, { type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

export interface PinnedTarget {
  url: URL;
  /** The one address the connection is made to: an address that was checked. */
  address: string;
}

export type PinnedFailure = 'timeout' | 'aborted' | 'too-large' | 'network';

export class PinnedRequestError extends Error {
  readonly code: PinnedFailure;
  /** The system error code of a network failure (`ECONNREFUSED`), when there is one. */
  readonly systemCode: string | undefined;
  constructor(code: PinnedFailure, systemCode?: string) {
    super(`request failed: ${code}`);
    this.name = 'PinnedRequestError';
    this.code = code;
    this.systemCode = systemCode;
  }
}

export interface PinnedRequestOptions {
  method: string;
  headers: Record<string, string>;
  body?: string | Buffer;
  timeoutMs: number;
  maxResponseBytes: number;
  /** What a body over `maxResponseBytes` does: stop reading and answer (`truncate`) or reject (`fail`). */
  overflow: 'truncate' | 'fail';
  signal?: AbortSignal;
}

export interface PinnedResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** The host of a URL without the brackets of an IPv6 literal. */
export const hostOf = (url: URL): string =>
  url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;

export function pinnedRequest(
  target: PinnedTarget,
  options: PinnedRequestOptions,
): Promise<PinnedResponse> {
  const { url, address } = target;
  const secure = url.protocol === 'https:';
  const family = isIP(address);
  const host = hostOf(url);
  const body = options.body;
  return new Promise<PinnedResponse>((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | undefined, response?: PinnedResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve(response!);
    };
    const request = (secure ? https : http).request(
      {
        method: options.method,
        host,
        port: url.port === '' ? undefined : Number(url.port),
        path: `${url.pathname}${url.search}`,
        headers: {
          ...options.headers,
          ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }),
        },
        // The address that was checked is the address that is used: no second lookup.
        lookup: (_name, lookupOptions, callback) => {
          const answer = { address, family };
          if ((lookupOptions as { all?: boolean }).all) {
            (callback as (e: null, a: unknown) => void)(null, [answer]);
          } else {
            callback(null, address, family);
          }
        },
        ...(secure && isIP(host) === 0 ? { servername: host } : {}),
        agent: false,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const chunks: Buffer[] = [];
        let received = 0;
        const answer = () => ({ status, headers: response.headers, body: Buffer.concat(chunks) });
        response.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > options.maxResponseBytes) {
            response.destroy();
            if (options.overflow === 'fail') finish(new PinnedRequestError('too-large'));
            else finish(undefined, answer());
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => finish(undefined, answer()));
        // A body cut off by the peer is a network failure for a caller that reads it, and what came for one that does not.
        response.on('error', () =>
          options.overflow === 'fail'
            ? finish(new PinnedRequestError('network'))
            : finish(undefined, answer()),
        );
        response.on('close', () =>
          response.complete || options.overflow === 'truncate'
            ? finish(undefined, answer())
            : finish(new PinnedRequestError('network')),
        );
      },
    );
    const timer = setTimeout(() => {
      request.destroy();
      finish(new PinnedRequestError('timeout'));
    }, options.timeoutMs);
    const onAbort = () => {
      request.destroy();
      finish(new PinnedRequestError('aborted'));
    };
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener('abort', onAbort);
    request.on('error', (error: NodeJS.ErrnoException) =>
      finish(new PinnedRequestError('network', error.code)),
    );
    request.end(body);
  });
}
