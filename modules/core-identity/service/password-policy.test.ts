// The rules of a new password (ASVS 6.1.2, 6.2.4, 6.2.11, 6.2.12) at every place a password is set:
// register, reset, change, first-run token and create-admin. The breach service is a stub that
// knows the passwords a test gives it; only the adapter's own tests speak HTTP.
import { Invalid } from '@divportal/contracts';
import { createStubPwnedPasswords, pwnedPasswordFailures } from '@divportal/integrations';
import { makeAuthMethod, makeSetting, makeUser } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { useIdentity } from '../test/harness.ts';
import { tokenFrom } from '../test/mail.ts';
import { hashPassword } from './password.ts';
import { settingsSchema, type IdentitySettings } from './settings.ts';

const identity = useIdentity();
const GOOD = 'correct horse battery';
const LEAKED = 'hunter2-leaked-long';
const NEW_GOOD = 'another long passphrase';

type Pool = { query: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }> };
const rows = async (kernel: { pool: Pool }, sql: string) =>
  (await kernel.pool.query(sql)).rows as Record<string, unknown>[];
const settingsOf = (
  values: Partial<ReturnType<typeof settingsSchema.parse>>,
): IdentitySettings => ({ get: () => Promise.resolve(settingsSchema.parse(values)) });

const fields = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Invalid);
  return (error as Invalid).errors?.map((e) => e.path);
};

async function start(options: Parameters<typeof identity.start>[0] = {}) {
  const pwned = createStubPwnedPasswords({ breached: [LEAKED] });
  const shown: string[] = [];
  const started = await identity.start({ pwned, announce: (t) => shown.push(t), ...options });
  const withPassword = async (overrides: Parameters<typeof makeUser>[1] = {}) => {
    // No role: `actorOf` gives the role `user` when a test needs a session.
    const user = await makeUser(started.kernel.pool, { emailVerified: false, ...overrides });
    await makeAuthMethod(started.kernel.pool, user, { passwordHash: await hashPassword(GOOD) });
    return user;
  };
  return { ...started, pwned, shown, withPassword };
}

describe('a breached password', () => {
  it('is refused on register with a 422 on the password field, before anything is spent or written [ASVS-6.2.4]', async () => {
    const { kernel, identity: id, mail } = await start();
    const path = await fields(
      id.accounts.register({ username: 'carol', email: 'carol@example.org', password: LEAKED }),
    );
    expect(path).toEqual(['password']);
    expect(await rows(kernel, 'select 1 from identity_user')).toEqual([]);
    expect(await mail.all()).toEqual([]);
    // The mail budget of the address was not spent either.
    expect(await rows(kernel, 'select 1 from kernel_rate_bucket')).toEqual([]);
  });

  it('is refused on register for a taken address as well, so the two paths answer alike', async () => {
    const { identity: id, withPassword } = await start();
    await withPassword({ username: 'alice', email: 'alice@example.org' });
    expect(
      await fields(
        id.accounts.register({ username: 'carol', email: 'alice@example.org', password: LEAKED }),
      ),
    ).toEqual(['password']);
  });

  it('is refused on reset, and the link stays usable [ASVS-6.2.12]', async () => {
    const { identity: id, mail, withPassword } = await start();
    await withPassword({ username: 'alice', email: 'alice@example.org' });
    await id.recovery.requestReset({ email: 'alice@example.org' });
    const token = tokenFrom((await mail.all())[0]);

    expect(await fields(id.recovery.confirmReset({ token, password: LEAKED }))).toEqual([
      'password',
    ]);
    await expect(id.recovery.confirmReset({ token, password: NEW_GOOD })).resolves.toBeUndefined();
  });

  it('does not tell how often it was seen, and names no part of the password', async () => {
    const { identity: id } = await start();
    const error = (await id.accounts
      .register({ username: 'carol', email: 'carol@example.org', password: LEAKED })
      .catch((e: unknown) => e)) as Invalid;
    expect(JSON.stringify(error.errors)).not.toMatch(/\d/);
    expect(JSON.stringify(error)).not.toContain(LEAKED);
  });
});

describe('the breach check', () => {
  it('accepts the password, logs a warning without it, and counts the failure when the service does not answer', async () => {
    const logLines: string[] = [];
    const pwned = createStubPwnedPasswords({ unavailable: true });
    const { identity: id } = await start({ pwned, logLines });
    const before = pwnedPasswordFailures();

    await expect(
      id.accounts.register({ username: 'carol', email: 'carol@example.org', password: LEAKED }),
    ).resolves.toMatchObject({ username: 'carol' });

    expect(pwnedPasswordFailures()).toBe(before + 1);
    const log = logLines.join('');
    expect(log).toContain('breach check is unavailable');
    expect(log).not.toContain(LEAKED);
  });

  it('is skipped, and the service not asked, when passwordBreachCheck is off', async () => {
    const { identity: id, pwned } = await start({
      settings: settingsOf({ passwordBreachCheck: false }),
    });
    await expect(
      id.accounts.register({ username: 'carol', email: 'carol@example.org', password: LEAKED }),
    ).resolves.toMatchObject({ username: 'carol' });
    expect(pwned.asked).toEqual([]);
  });
});

describe('context words', () => {
  it('refuses the documented project words, whole or inside the password [ASVS-6.1.2]', async () => {
    const { identity: id } = await start();
    const attempts = ['divportal', 'BrAPI', 'IPK', 'my-DivPortal-password', 'x ipk y z'];
    for (const [index, password] of attempts.entries()) {
      const error = await id.accounts
        .register({ username: `user${index}`, email: `u${index}@example.org`, password })
        .catch((e: unknown) => e);
      expect(error, password).toBeInstanceOf(Invalid);
    }
  });

  it('refuses the instance name, the host, the username and the email address of the person [ASVS-6.2.11]', async () => {
    const { kernel, identity: id } = await start({
      env: { ORIGIN: 'https://monitoring.example.org' },
    });
    await makeSetting(kernel.pool, 'core.settings', { branding: { instanceName: 'Plant Atlas' } });

    const register = (password: string) =>
      id.accounts.register({ username: 'hopper-g', email: 'grace.hopper@example.org', password });
    for (const password of [
      'plant atlas 2024',
      'my-ATLAS-key',
      'monitoring.example.org',
      'the monitoring horse',
      'hopper-g',
      'hopper-g-1234',
      'GRACE.HOPPER',
      'grace xyz abc',
    ]) {
      expect(await fields(register(password)), password).toEqual(['password']);
    }
    // Not whole words.
    await expect(register('atlases and graceful hoppers')).resolves.toMatchObject({
      username: 'hopper-g',
    });
  });
});
