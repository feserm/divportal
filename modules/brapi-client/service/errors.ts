// The one error of brapi.client (DivPortal ADR-0004, section 2). It names the call, the kind and the status, and never
// carries the token, the URL with its query, a header or any part of a response body: the server's text is untrusted
// and could echo the request.
import type { BrapiCall } from '@divportal/contracts/brapi';

export const BRAPI_ERROR_KINDS = [
  /** The server answered a status other than 200 (or 202 for a search). */
  'http',
  'timeout',
  /** The connection failed, or the name did not resolve. */
  'network',
  /** The server answered 3xx; redirects are never followed. */
  'redirect',
  /** The body was over the size limit, or a read needed more pages than allowed. */
  'too-large',
  /** The body was not JSON, or not a BrAPI envelope. */
  'invalid-response',
  /** The calling module did not declare the call in its manifest. */
  'not-declared',
  /** The server does not offer the call (or nothing is known yet about what it offers). */
  'not-offered',
  /** A write: v1 never writes to the BrAPI server. */
  'write-refused',
  /** The request budget stayed empty, or the server asked to wait, for longer than allowed. */
  'busy',
  /** No base URL or no token is set. */
  'not-configured',
  /** The address of the server is not allowed (scheme, private range, metadata address). */
  'address-refused',
  /** A search the server cannot answer: several values in one field, or a field without a `GET` form, and no `POST search`. */
  'query-not-supported',
] as const;

export type BrapiErrorKind = (typeof BRAPI_ERROR_KINDS)[number];

export class BrapiError extends Error {
  readonly kind: BrapiErrorKind;
  /** `GET studies`, as the manifest spells it. */
  readonly call: string | undefined;
  readonly status: number | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    kind: BrapiErrorKind,
    details: { call?: BrapiCall | string; status?: number; retryAfterSeconds?: number } = {},
  ) {
    const call =
      typeof details.call === 'string'
        ? details.call
        : details.call
          ? `${details.call.method} ${details.call.service}`
          : undefined;
    super(
      `BrAPI${call ? ` ${call}` : ''}: ${kind}${details.status === undefined ? '' : ` ${details.status}`}`,
    );
    this.name = 'BrapiError';
    this.kind = kind;
    this.call = call;
    this.status = details.status;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}
