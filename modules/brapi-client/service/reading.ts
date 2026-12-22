// Helpers every feature module that reads BrAPI shares (DivPortal ADR-0005, sections 4 and 9; ADR-0006, sections 3
// and 9): one object by its DbId, and a `BrapiError` as the problem a route answers. They moved here from brapi.core
// with M4, so brapi.core and brapi.germplasm use one implementation.
import { DomainError, NotFound } from '@divportal/contracts';
import type { BrapiCall } from '@divportal/contracts/brapi';
import type { BrapiClient } from './client.ts';
import { BrapiError } from './errors.ts';

/** How one entity is read: its single-item call, its list call, and the DbId's name in both. */
export interface Entity {
  one: BrapiCall;
  list: BrapiCall;
  key: string;
}

/**
 * One object by its DbId, or `undefined` when the server has none: the single-item call when the module may use it
 * (a `404` is "none"), else the list call filtered by the DbId. Two objects for one DbId are an `invalid-response`.
 */
export async function readOne(
  client: Pick<BrapiClient, 'may' | 'get' | 'list'>,
  entity: Entity,
  id: string,
): Promise<unknown> {
  if (await client.may(entity.one)) {
    try {
      return (await client.get(entity.one, { path: { [entity.key]: id } })).result;
    } catch (error) {
      if (error instanceof BrapiError && error.kind === 'http' && error.status === 404)
        return undefined;
      throw error;
    }
  }
  const found: unknown[] = [];
  for await (const item of client.list(entity.list, { query: { [entity.key]: id }, pageSize: 2 })) {
    found.push(item);
    if (found.length > 1) throw new BrapiError('invalid-response', { call: entity.list });
  }
  return found[0];
}

export const BRAPI_BUSY = 'brapi-busy';
export const BRAPI_UNAVAILABLE = 'brapi-unavailable';

/**
 * A `BrapiError` as the problem a route answers: `busy` is a 503 with `Retry-After`; a call that is not offered or not
 * declared is the 404 of the module gate (the module is about to be gated); anything else is a 502 that names the kind
 * and nothing of the server's answer. Never a 500. Any other error is returned as it is.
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
