import { type UserActor } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { auditActorOf } from './audit.ts';

describe('auditActorOf', () => {
  const user: UserActor = {
    kind: 'user',
    userId: 'u-1',
    username: 'alice',
    roles: ['admin'],
    via: 'session',
  };

  it('names the user of a session, and neither the username nor the roles', () => {
    expect(auditActorOf(user)).toEqual({ kind: 'user', userId: 'u-1' });
  });

  it('names the owner and the id of a token, and never anything else', () => {
    expect(auditActorOf({ ...user, via: 'token', tokenId: 't-9', scopes: ['x'] })).toEqual({
      kind: 'token',
      userId: 'u-1',
      tokenId: 't-9',
    });
    expect(auditActorOf({ ...user, via: 'token' })).toEqual({
      kind: 'token',
      userId: 'u-1',
      tokenId: null,
    });
  });
});
