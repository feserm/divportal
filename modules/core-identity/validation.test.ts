import { describe, expect, it } from 'vitest';
import { createTokenInput, createUserInput, password, scope, username } from './validation.ts';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('username', () => {
  it.each<[string, string, boolean]>([
    ['the shortest', 'abc', true],
    ['the longest', 'a'.repeat(31), true],
    ['too short', 'ab', false],
    ['too long', 'a'.repeat(32), false],
    ['upper case', 'Alice', false],
    ['a non-ASCII letter', 'älice', false],
  ])('%s: %j', (_name, value, valid) => {
    expect(ok(username, value)).toBe(valid);
  });
});

describe('password', () => {
  it.each<[string, string, boolean]>([
    ['the shortest', 'a'.repeat(8), true],
    ['the longest', 'a'.repeat(255), true],
    ['too short', 'a'.repeat(7), false],
    ['too long', 'a'.repeat(256), false],
  ])('%s [ASVS-6.2.1] [ASVS-6.2.5] [ASVS-6.2.9]', (_name, value, valid) => {
    expect(ok(password, value)).toBe(valid);
  });
});

describe('createUserInput', () => {
  const local = { provider: 'local', password: 'long enough password' };
  const base = { username: 'alice', auth: local };

  it('accepts a password account and applies the defaults', () => {
    expect(createUserInput.parse(base)).toEqual({
      username: 'alice',
      emailVerified: false,
      status: 'pending',
      auth: local,
    });
  });

  it.each<[string, unknown]>([
    ['an unknown field', { ...base, isBootstrapAdmin: true }],
    [
      'a password for a provider',
      { ...base, auth: { provider: 'oidc', password: 'x'.repeat(10) } },
    ],
    [
      'a verified address on a password account',
      { ...base, email: 'a@example.org', emailVerified: true },
    ],
  ])('rejects %s', (_name, input) => {
    expect(createUserInput.safeParse(input).success).toBe(false);
  });

  it('never repeats the password in an error message', () => {
    const result = createUserInput.safeParse({
      ...base,
      auth: { provider: 'local', password: 'tiny' },
    });
    expect(JSON.stringify(result.error?.issues)).not.toContain('tiny');
  });
});

describe('scope', () => {
  it.each<[string, string, boolean]>([
    ['a permission id', 'core.identity.me.read', true],
    ['kebab case in a segment', 'core.identity.auth-method.link', true],
    ['two segments', 'germplasm.read', true],
    ['the legacy shape read:<resource>', 'read:germplasm', false],
    ['a wildcard', 'core.identity.*', false],
  ])('%s: %j', (_name, value, valid) => {
    expect(ok(scope, value)).toBe(valid);
  });
});

describe('createTokenInput', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const GOOD = ['core.a.read'];
  it('defaults to no expiry, trims the name, sorts and de-duplicates scopes', () => {
    expect(createTokenInput.parse({ name: ' ci ', scopes: ['core.identity.me.read'] })).toEqual({
      name: 'ci',
      scopes: ['core.identity.me.read'],
      expiresAt: null,
    });
    expect(
      createTokenInput.parse({
        name: 'a',
        scopes: ['core.b.write', 'core.a.read', 'core.a.read'],
        expiresAt: future,
      }),
    ).toEqual({
      name: 'a',
      scopes: ['core.a.read', 'core.b.write'],
      expiresAt: new Date(future),
    });
  });

  it.each<[string, unknown]>([
    ['an empty scope list', { name: 'a', scopes: [] }],
    ['a control character in the name', { name: 'a\u0000b', scopes: GOOD }],
    ['an extra field', { name: 'a', scopes: GOOD, admin: true }],
  ])('refuses %s', (_name, value) => {
    expect(ok(createTokenInput, value)).toBe(false);
  });
});
