// The id_token checks (defect 5), table-driven: each row breaks exactly one thing.
import { createHash } from 'node:crypto';
import { SignJWT, exportJWK, exportSPKI, generateKeyPair, type JSONWebKeySet } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { InvalidIdToken, type IdTokenFailure } from './oidc-errors.ts';
import { mergeUserinfo, verifyIdToken, type IdentityClaims } from './oidc-token.ts';

const ISSUER = 'https://idp.example.org/realms/test';
const CLIENT = 'divportal';
const NONCE = 'a-nonce-value';
const NOW = new Date('2026-10-02T12:00:00Z');
const now = Math.floor(NOW.getTime() / 1000);
const nonceHash = createHash('sha256').update(NONCE).digest('base64url');
const expected = { issuer: ISSUER, clientId: CLIENT, nonceHash, now: NOW };

let good: Awaited<ReturnType<typeof generateKeyPair>>;
let other: Awaited<ReturnType<typeof generateKeyPair>>;
let keys: JSONWebKeySet;

beforeAll(async () => {
  good = await generateKeyPair('RS256', { extractable: true });
  other = await generateKeyPair('RS256', { extractable: true });
  keys = { keys: [{ ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] };
});

const without = (name: string): Record<string, unknown> => {
  const claims = baseClaims();
  delete claims[name];
  return claims;
};
const baseClaims = (): Record<string, unknown> => ({
  iss: ISSUER,
  aud: CLIENT,
  sub: 'user-1',
  iat: now - 5,
  exp: now + 300,
  nonce: NONCE,
  email: 'a@example.org',
  email_verified: true,
  preferred_username: 'alice',
});

async function sign(claims: Record<string, unknown>, key = good.privateKey, kid = 'k1') {
  return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid }).sign(key);
}
const b64 = (v: string) => Buffer.from(v).toString('base64url');

describe('verifyIdToken', () => {
  it('accepts a good token and returns only the claims we use', async () => {
    const claims = await verifyIdToken(await sign(baseClaims()), keys, expected);
    expect(claims).toEqual({
      subject: 'user-1',
      email: 'a@example.org',
      emailVerified: true,
      preferredUsername: 'alice',
      authTime: undefined,
      raw: { email: 'a@example.org', preferred_username: 'alice' },
      received: expect.arrayContaining(['sub', 'email', 'email_verified', 'nonce']) as unknown,
    });
  });

  it('accepts several audiences when azp is us, and an azp that is us with one audience', async () => {
    await verifyIdToken(
      await sign({ ...baseClaims(), aud: [CLIENT, 'other'], azp: CLIENT }),
      keys,
      expected,
    );
    await verifyIdToken(await sign({ ...baseClaims(), azp: CLIENT }), keys, expected);
  });

  it('accepts clock differences within the skew', async () => {
    await verifyIdToken(await sign({ ...baseClaims(), exp: now - 30 }), keys, expected);
    await verifyIdToken(
      await sign({ ...baseClaims(), iat: now + 30, nbf: now + 30 }),
      keys,
      expected,
    );
  });

  const cases: [string, () => Promise<string>, IdTokenFailure][] = [
    ['an expired token', () => sign({ ...baseClaims(), exp: now - 120 }), 'expired'],
    [
      'a token that is not valid yet',
      () => sign({ ...baseClaims(), nbf: now + 600 }),
      'not-yet-valid',
    ],
    [
      'a token issued in the future',
      () => sign({ ...baseClaims(), iat: now + 600, exp: now + 900 }),
      'iat',
    ],
    ['no exp', () => sign(without('exp')), 'claims'],
    ['no sub', () => sign(without('sub')), 'claims'],
    [
      'the wrong issuer',
      () => sign({ ...baseClaims(), iss: 'https://evil.example.org' }),
      'issuer',
    ],
    ['the wrong audience', () => sign({ ...baseClaims(), aud: 'someone-else' }), 'audience'],
    [
      'several audiences and no azp',
      () => sign({ ...baseClaims(), aud: [CLIENT, 'other'] }),
      'azp',
    ],
    ['an azp that is not us', () => sign({ ...baseClaims(), azp: 'other' }), 'azp'],
    ['a different nonce', () => sign({ ...baseClaims(), nonce: 'tampered' }), 'nonce'],
    ['no nonce', () => sign(without('nonce')), 'nonce'],
    ['a signature by another key', () => sign(baseClaims(), other.privateKey), 'signature'],
    [
      'a kid that is not in the key set',
      () => sign(baseClaims(), good.privateKey, 'unknown'),
      'unknown-key',
    ],
    [
      'alg none',
      () => Promise.resolve(`${b64('{"alg":"none"}')}.${b64(JSON.stringify(baseClaims()))}.`),
      'algorithm',
    ],
    [
      'HS256 keyed with the public key (algorithm confusion)',
      async () =>
        new SignJWT(baseClaims())
          .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
          .sign(new TextEncoder().encode(await exportSPKI(good.publicKey))),
      'algorithm',
    ],
    ['a token that is not a JWT', () => Promise.resolve('not.a.jwt'), 'malformed'],
  ];

  it.each(cases)('refuses %s [ASVS-10.5.3] [ASVS-10.5.4]', async (_name, make, reason) => {
    const error = await verifyIdToken(await make(), keys, expected).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidIdToken);
    expect((error as InvalidIdToken).reason).toBe(reason);
    expect((error as InvalidIdToken).status).toBe(401);
  });

  it('refuses a token whose payload was swapped under the old signature', async () => {
    const [h, , s] = (await sign(baseClaims())).split('.');
    const forged = b64(JSON.stringify({ ...baseClaims(), sub: 'admin' }));
    await expect(verifyIdToken(`${h}.${forged}.${s}`, keys, expected)).rejects.toMatchObject({
      reason: 'signature',
    });
  });

  it('counts email_verified only when it is the boolean true', async () => {
    for (const value of ['true', 1]) {
      const claims = await verifyIdToken(
        await sign({ ...baseClaims(), email_verified: value }),
        keys,
        expected,
      );
      expect(claims.emailVerified).toBe(false);
    }
  });
});

describe('verifyIdToken: auth_time of a re-authentication (ADR 0025)', () => {
  const notBefore = new Date(NOW.getTime() - 60_000); // the request, less the skew
  const reauth = { ...expected, authTimeNotBefore: notBefore };
  const withAuthTime = (authTime: unknown) => sign({ ...baseClaims(), auth_time: authTime });

  it('returns auth_time and does not require it for an ordinary login', async () => {
    expect((await verifyIdToken(await withAuthTime(now - 3600), keys, expected)).authTime).toBe(
      now - 3600,
    );
    expect(
      (await verifyIdToken(await sign(baseClaims()), keys, expected)).authTime,
    ).toBeUndefined();
  });

  it.each([
    ['at the moment of the request', now - 60, true],
    ['one second before the earliest accepted time', now - 61, false],
  ])('an auth_time %s', async (_name, authTime, accepted) => {
    const outcome = verifyIdToken(await withAuthTime(authTime), keys, reauth);
    if (accepted) await expect(outcome).resolves.toMatchObject({ authTime });
    else await expect(outcome).rejects.toMatchObject({ reason: 'auth-time-stale' });
  });

  it.each([
    ['none', async () => sign(baseClaims())],
    ['a string', () => withAuthTime(String(now))],
  ])('refuses %s as auth_time when a re-authentication was asked for', async (_name, make) => {
    await expect(verifyIdToken(await make(), keys, reauth)).rejects.toMatchObject({
      reason: 'auth-time-missing',
    });
    await expect(verifyIdToken(await make(), keys, reauth)).rejects.toBeInstanceOf(InvalidIdToken);
  });
});

describe('mergeUserinfo', () => {
  const base = (over: Partial<IdentityClaims> = {}): IdentityClaims => ({
    subject: 's-1',
    email: undefined,
    emailVerified: false,
    preferredUsername: undefined,
    authTime: undefined,
    raw: {},
    received: [],
    ...over,
  });

  it.each([
    [
      'never verifies an id_token address with userinfo',
      base({ email: 'a@x.org', emailVerified: false }),
      { sub: 's-1', email: 'b@x.org', email_verified: true },
      { email: 'a@x.org', emailVerified: false },
    ],
    [
      'counts only the boolean true',
      base(),
      { sub: 's-1', email: 'a@x.org', email_verified: 'true' },
      { email: 'a@x.org', emailVerified: false },
    ],
  ])('%s', (_name, claims, userinfo, expected) => {
    expect(mergeUserinfo(claims, userinfo)).toMatchObject(expected);
  });
});
