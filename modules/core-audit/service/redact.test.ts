import { describe, expect, it } from 'vitest';
import { isSecretKey, prepare, redact, REDACTED } from './redact.ts';
import { DEFAULT_REDACT_KEYS } from './redact.ts';

describe('isSecretKey', () => {
  it.each([
    ['password', true],
    ['newPassword', true],
    ['token', true],
    ['x-csrf-token', true],
    ['clientSecret', true],
    ['api-key', true],
    ['code', true],
    // not secrets: a longer word that only contains one, an id of a token, a list of values
    ['values', false],
    ['tokenId', false],
    ['username', false],
  ])('%s → %s', (key, expected) => {
    expect(isSecretKey(key, DEFAULT_REDACT_KEYS)).toBe(expected);
  });
});

describe('redact', () => {
  it('replaces secret keys at any depth, in objects and arrays', () => {
    const body = {
      name: 'ok',
      password: 'hunter2',
      nested: { deep: { token: 't0ps3cret', keep: 1 }, list: [{ secret: 's' }, { fine: true }] },
      array: [[{ authorization: 'Bearer abc' }], 'plain'],
    };
    expect(redact(body)).toEqual({
      name: 'ok',
      password: REDACTED,
      nested: { deep: { token: REDACTED, keep: 1 }, list: [{ secret: REDACTED }, { fine: true }] },
      array: [[{ authorization: REDACTED }], 'plain'],
    });
  });

  it("hides the route's own keys on top of the default ones", () => {
    expect(redact({ iban: 'DE00', Pin: 1, name: 'n' }, ['iban', 'PIN'])).toEqual({
      iban: REDACTED,
      Pin: REDACTED,
      name: 'n',
    });
  });

  it('hides a whole subtree under a secret key, not only strings', () => {
    expect(redact({ secret: { a: 1, b: [1, 2] }, code: 12345 })).toEqual({
      secret: REDACTED,
      code: REDACTED,
    });
  });

  it('keeps __proto__ as data and does not pollute the prototype', () => {
    const parsed = JSON.parse('{"__proto__":{"polluted":true},"a":1}') as unknown;
    const out = redact(parsed) as Record<string, unknown>;
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(out)).toEqual(['__proto__', 'a']);
  });
});

describe('prepare', () => {
  it('redacts before it caps, so a secret does not survive in the preview', () => {
    const body = { password: 'hunter2-hunter2', filler: 'x'.repeat(20_000) };
    const prepared = prepare(body);
    expect(prepared.truncated).toBe(true);
    expect(JSON.stringify(prepared.value)).not.toContain('hunter2');
  });
});
