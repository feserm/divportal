import { randomUUID } from 'node:crypto';
import {
  makeAuthMethod,
  makeRoleAssignment,
  makeSession,
  makeToken,
  makeUser,
} from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import manifest, { USER_PERMISSIONS } from './module.ts';
import { useIdentity } from './test/harness.ts';

const identity = useIdentity();

/** Runs a statement that must be refused and returns the constraint it broke. */
async function refused(run: Promise<unknown>): Promise<string> {
  const error = await run.then(
    () => undefined,
    (e: unknown) => e as { constraint?: string; cause?: { constraint?: string }; message: string },
  );
  expect(error, 'the statement should have been refused').toBeDefined();
  return error!.constraint ?? error!.cause?.constraint ?? error!.message;
}

describe('the module', () => {
  it('contributes the manual policy and exactly one authenticator', async () => {
    const { kernel } = await identity.start();
    expect(kernel.composition.registries.get('auth.approvalPolicy')?.entries).toEqual([
      { module: 'core.identity', value: expect.objectContaining({ id: 'manual' }) as unknown },
    ]);
    expect(kernel.composition.registries.get('kernel.authenticator')?.entries).toHaveLength(1);
  });

  it('creates exactly its ten tables, all with the module prefix', async () => {
    const { kernel } = await identity.start();
    const { rows } = await kernel.pool.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name like 'identity\\_%' order by 1`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'identity_auth_method',
      'identity_first_run_token',
      'identity_login_failure',
      'identity_login_state',
      'identity_login_throttle',
      'identity_mail_token',
      'identity_session',
      'identity_token',
      'identity_user',
    ]);
    const others = await kernel.pool.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name not like 'identity\\_%' and table_name not like 'kernel\\_%'
          and table_name not like 'authz\\_%' and table_name not like 'settings\\_%' and table_name not like 'blob\\_%' and table_name not like 'notify\\_%'`, // the tables of the modules this one depends on
    );
    expect(others.rows).toEqual([]);
  });

  it('keeps no secret in the clear: every secret or password column is a hash', async () => {
    const { kernel } = await identity.start();
    const { rows } = await kernel.pool.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_name like 'identity\\_%' and column_name ~ 'secret|password|token|session_id|state'`,
    );
    expect(rows.map((r) => `${r.table_name}.${r.column_name}`).sort()).toEqual([
      'identity_auth_method.password_hash',
      'identity_first_run_token.secret_hash',
      'identity_login_state.reauth_session_id', // the id of a session row, which holds no secret
      'identity_login_state.state_hash',
      'identity_mail_token.secret_hash',
      'identity_session.secret_hash',
      'identity_token.secret_hash',
    ]);
  });

  it('stores a session and a token only as hashes of what the client holds', async () => {
    const { kernel } = await identity.start();
    const user = await makeUser(kernel.pool);
    const { row: session, secret } = await makeSession(kernel.pool, user);
    const { token } = await makeToken(kernel.pool, user, { secretHash: '$argon2id$x' });
    const stored =
      JSON.stringify((await kernel.pool.query('select * from identity_session')).rows) +
      JSON.stringify((await kernel.pool.query('select * from identity_token')).rows);
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain(token);
    expect(session.id).not.toBe(secret);
  });
});

describe('the permissions identity gives to roles (authz.defaultRole)', () => {
  it('gives the role user every self-service permission, Reviewer nothing, and Admin everything', async () => {
    const { kernel, authz } = await identity.start();
    const admin = {
      kind: 'user',
      userId: randomUUID(),
      username: 'a',
      roles: [],
      via: 'session',
    } as const;
    await makeRoleAssignment(kernel.pool, { id: admin.userId }, 'admin');
    const roles = Object.fromEntries((await authz.listRoles(admin)).map((r) => [r.key, r]));
    expect(roles.user!.permissions.filter((p) => p.startsWith('core.identity.'))).toEqual(
      [...USER_PERMISSIONS].sort(),
    );
    expect(roles.reviewer!.permissions).toEqual([]);
    expect(roles.admin!.permissions).toEqual(
      expect.arrayContaining(['core.identity.role.assign', 'core.identity.token.manage-any']),
    );
  });

  it('keeps administration out of the role user: nothing that approves, assigns roles or manages any token', () => {
    const declared = Object.keys(manifest.permissions ?? {});
    const adminOnly = declared.filter((permission) => !USER_PERMISSIONS.includes(permission));
    expect(adminOnly.sort()).toEqual([
      'core.identity.role.assign',
      'core.identity.role.read',
      'core.identity.session.manage-any',
      'core.identity.token.manage-any',
      'core.identity.user.approve',
      'core.identity.user.deactivate',
      'core.identity.user.list-pending',
      'core.identity.user.read',
      'core.identity.user.reject',
    ]);
    for (const permission of USER_PERMISSIONS) expect(declared).toContain(permission);
  });
});

describe('the constraints of the tables', () => {
  it('keeps a username unique', async () => {
    const { kernel } = await identity.start();
    await makeUser(kernel.pool, { username: 'alice' });
    expect(await refused(makeUser(kernel.pool, { username: 'alice' }))).toBe(
      'identity_user_username_uidx',
    );
  });

  it.each(['Alice', 'a'.repeat(32)])('refuses the username %j', async (username) => {
    const { kernel } = await identity.start();
    expect(await refused(makeUser(kernel.pool, { username }))).toBe(
      'identity_user_username_format',
    );
  });

  it('lets only one user hold a verified address, in any letter case; unverified ones may repeat', async () => {
    const { kernel } = await identity.start();
    await makeUser(kernel.pool, { email: 'x@example.org', emailVerified: true });
    expect(
      await refused(makeUser(kernel.pool, { email: 'X@Example.org', emailVerified: true })),
    ).toBe('identity_user_email_verified_uidx');
    await expect(makeUser(kernel.pool, { email: 'x@example.org' })).resolves.toBeTruthy();
    await expect(makeUser(kernel.pool, { email: 'x@example.org' })).resolves.toBeTruthy();
  });

  it('keeps (provider, subject) unique, and one password account per user', async () => {
    const { kernel } = await identity.start();
    const [one, two] = [await makeUser(kernel.pool), await makeUser(kernel.pool)];
    await makeAuthMethod(kernel.pool, one, { provider: 'idp', subject: 's1' });
    expect(
      await refused(makeAuthMethod(kernel.pool, two, { provider: 'idp', subject: 's1' })),
    ).toBe('identity_auth_method_provider_subject_uidx');
    await makeAuthMethod(kernel.pool, one); // local
    expect(await refused(makeAuthMethod(kernel.pool, one, { subject: 'another' }))).toBe(
      'identity_auth_method_local_user_uidx',
    );
    // A user may have several identity-provider accounts.
    await expect(
      makeAuthMethod(kernel.pool, one, { provider: 'idp', subject: 's2' }),
    ).resolves.toBeTruthy();
  });

  it('keeps a token prefix unique and a live token name unique per user', async () => {
    const { kernel } = await identity.start();
    const [one, two] = [await makeUser(kernel.pool), await makeUser(kernel.pool)];
    const { row } = await makeToken(kernel.pool, one, { name: 'ci' });
    expect(await refused(makeToken(kernel.pool, one, { name: 'ci' }))).toBe(
      'identity_token_user_name_uidx',
    );
    await expect(makeToken(kernel.pool, two, { name: 'ci' })).resolves.toBeTruthy();
    // A revoked token frees its name (rotation relies on it).
    await kernel.pool.query('update identity_token set revoked_at = now() where id = $1', [row.id]);
    await expect(makeToken(kernel.pool, one, { name: 'ci' })).resolves.toBeTruthy();
    expect(
      await refused(
        kernel.pool.query(`update identity_token set prefix = $1 where id <> $2`, [
          row.prefix,
          row.id,
        ]),
      ),
    ).toBe('identity_token_prefix_uidx');
  });

  it('keeps session secrets unique and deletes a user’s sessions, tokens and methods with the user', async () => {
    const { kernel } = await identity.start();
    const user = await makeUser(kernel.pool);
    const { row } = await makeSession(kernel.pool, user);
    await makeSession(kernel.pool, user);
    await makeToken(kernel.pool, user);
    await makeAuthMethod(kernel.pool, user);
    expect(
      await refused(
        kernel.pool.query(
          `insert into identity_session (id, user_id, secret_hash, expires_at, absolute_expires_at)
           select gen_random_uuid(), user_id, secret_hash, expires_at, absolute_expires_at from identity_session where id = $1`,
          [row.id],
        ),
      ),
    ).toBe('identity_session_secret_hash_uidx');

    await kernel.pool.query(`delete from identity_user where id = $1`, [user.id]);
    for (const table of ['identity_session', 'identity_token', 'identity_auth_method']) {
      expect((await kernel.pool.query(`select 1 from ${table}`)).rows).toEqual([]);
    }
  });
});
