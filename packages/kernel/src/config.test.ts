import { describe, expect, it } from 'vitest';
import { KernelStartupError } from './errors.ts';
import { loadConfig } from './config.ts';

const base = { DATABASE_URL: 'postgres://divportal:s3cret-pw@localhost:5432/divportal' };

function problemsOf(env: Record<string, string | undefined>): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof KernelStartupError) return error.problems;
    throw error;
  }
  throw new Error('expected loadConfig to fail');
}

describe('loadConfig', () => {
  it('applies the defaults', () => {
    expect(loadConfig(base)).toEqual({
      ...base,
      PROFILE: 'full',
      PORT: 3000,
      BASE_PATH: '/',
      LOG_LEVEL: 'info',
      WORKER_MODE: 'inline',
      ORIGIN: 'http://localhost:3000',
      TRUSTED_PROXIES: [],
    });
  });

  it.each([[' 10.0.0.0/8 , fd00::/8,,::1', ['10.0.0.0/8', 'fd00::/8', '::1']]])(
    'reads TRUSTED_PROXIES %j',
    (value, expected) => {
      expect(loadConfig({ ...base, TRUSTED_PROXIES: value }).TRUSTED_PROXIES).toEqual(expected);
    },
  );

  const invalid: [string, Record<string, string>, string][] = [
    ['a missing DATABASE_URL', {}, 'DATABASE_URL: Invalid input'],
    [
      'a DATABASE_URL that is not postgres',
      { DATABASE_URL: 'mysql://x/y' },
      'DATABASE_URL: must be a postgres:// or postgresql:// URL',
    ],
    ['PORT 70000', { ...base, PORT: '70000' }, 'PORT: '],
    [
      'a BASE_PATH with a trailing slash',
      { ...base, BASE_PATH: '/a/b/' },
      'BASE_PATH: must be "/" or a path',
    ],
    [
      'a TRUSTED_PROXIES entry that is no address',
      { ...base, TRUSTED_PROXIES: 'proxy.local' },
      'TRUSTED_PROXIES: must be a comma-separated list',
    ],
    [
      'an ORIGIN with a path',
      { ...base, ORIGIN: 'https://x.org/app' },
      'ORIGIN: must be an origin',
    ],
  ];

  it.each(invalid)('rejects %s', (_name, env, expected) => {
    expect(problemsOf(env).join('\n')).toContain(expected);
  });

  it('never echoes a value, so a password in DATABASE_URL cannot leak into the message', () => {
    try {
      loadConfig({ DATABASE_URL: 'mysql://divportal:s3cret-pw@localhost/x', PORT: 'oops-secret' });
    } catch (error) {
      expect((error as Error).message).not.toContain('s3cret-pw');
      expect((error as Error).message).not.toContain('oops-secret');
      return;
    }
    throw new Error('expected loadConfig to fail');
  });
});
