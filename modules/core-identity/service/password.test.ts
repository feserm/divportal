import { hash } from '@node-rs/argon2';
import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  passwordHashParams,
  PRODUCTION_PARAMS,
  TEST_PARAMS,
  verifyPassword,
} from './password.ts';

describe('password hashing parameters', () => {
  it('pins the production parameters: argon2id, 64 MiB, 3 passes, 1 lane, 32 bytes', () => {
    expect(PRODUCTION_PARAMS).toEqual({
      algorithm: 2, // Argon2id
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
      outputLen: 32,
    });
    expect(Object.isFrozen(PRODUCTION_PARAMS)).toBe(true);
  });

  it('uses cheap parameters only when NODE_ENV is "test"', () => {
    expect(passwordHashParams('test')).toBe(TEST_PARAMS);
    expect(TEST_PARAMS.memoryCost).toBeLessThan(PRODUCTION_PARAMS.memoryCost);
    expect(TEST_PARAMS.algorithm).toBe(PRODUCTION_PARAMS.algorithm);
  });

  it('salts: the same password gives two different hashes, and both verify', async () => {
    const [one, two] = await Promise.all([
      hashPassword('same password'),
      hashPassword('same password'),
    ]);
    expect(one).not.toBe(two);
    expect(await verifyPassword(one, 'same password')).toBe(true);
    expect(await verifyPassword(two, 'same password')).toBe(true);
  });

  it('verifies a hash made with other parameters (an old hash after the cost was raised)', async () => {
    const old = await hash('migrated', { ...TEST_PARAMS, memoryCost: 2_048, timeCost: 2 });
    expect(await verifyPassword(old, 'migrated')).toBe(true);
  });

  it.each(['', 'not a hash', '$2b$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ0123'])(
    'is a failed check, not an exception, for the stored value %j',
    async (stored) => {
      expect(await verifyPassword(stored, 'anything')).toBe(false);
    },
  );
});
