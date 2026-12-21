import { DomainError, Forbidden, NotFound } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_PENDING, LOCAL_ACCOUNTS_OFF } from '../problem-types.ts';
import {
  BadRequest,
  LOGIN_ERROR_CODES,
  loginErrorCode,
  ProviderUnavailable,
} from './oidc-errors.ts';

describe('loginErrorCode', () => {
  it('leaves everything else an error: another 403, an unknown provider, a bug', () => {
    expect(loginErrorCode(new Forbidden('x', LOCAL_ACCOUNTS_OFF), false)).toBeUndefined();
    expect(loginErrorCode(new Forbidden('x'), false)).toBeUndefined();
    expect(loginErrorCode(new NotFound('x'), false)).toBeUndefined();
    expect(loginErrorCode(new DomainError(500, 'x', 'y'), false)).toBeUndefined();
    expect(loginErrorCode(new Error('boom'), false)).toBeUndefined();
    expect(loginErrorCode('text', false)).toBeUndefined();
  });

  it('only ever returns a code of the fixed list, never text of the error', () => {
    const codes = [
      new Forbidden('Secret detail', ACCOUNT_PENDING),
      new BadRequest('provider said: oops'),
      new ProviderUnavailable('https://idp.internal/token failed'),
    ].map((error) => loginErrorCode(error, false));
    for (const code of codes) expect(LOGIN_ERROR_CODES).toContain(code);
  });
});
