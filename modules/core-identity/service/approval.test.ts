import { Conflict, Forbidden, type Actor } from '@divportal/contracts';
import { makeAuthMethod, makeRole, makeRoleAssignment, makeUser } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { useIdentity } from '../test/harness.ts';
import { settingsSchema } from './settings.ts';

const identity = useIdentity();

/** An administrator: holds the Admin role, so every permission and `core.authz.role.assign`. */
const makeAdmin = async (
  pool: Parameters<typeof makeUser>[0],
  overrides?: Parameters<typeof makeUser>[1],
) => {
  const made = await makeUser(pool, overrides);
  await makeRoleAssignment(pool, made, 'admin');
  return made;
};
const rolesOf = async (
  kernel: { pool: { query: (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }> } },
  id: string,
) =>
  (
    await kernel.pool.query(
      `select r.key, a.assigned_by from authz_role_assignment a join authz_role r on r.id = a.role_id
       where a.user_id = $1 order by r.key`,
      [id],
    )
  ).rows as { key: string; assigned_by: string | null }[];

const actorOf = (user: { id: string; username: string }): Actor => ({
  kind: 'user',
  userId: user.id,
  username: user.username,
  roles: [],
  via: 'session',
});
const rowOf = async (
  kernel: { pool: { query: (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }> } },
  id: string,
) =>
  (await kernel.pool.query('select status, deleted_at from identity_user where id = $1', [id]))
    .rows[0] as { status: string; deleted_at: Date | null };
const all = async (
  kernel: { pool: { query: (sql: string) => Promise<{ rows: unknown[] }> } },
  table: string,
) => (await kernel.pool.query(`select * from ${table}`)).rows as Record<string, unknown>[];

describe('approve', () => {
  it('turns a pending account active and emits identity.user.approved@1 with it', async () => {
    const { kernel, identity: id } = await identity.start();
    const admin = await makeAdmin(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending' });

    expect(await id.approval.approve(actorOf(admin), pending.id)).toBe('active');

    const row = await rowOf(kernel, pending.id);
    expect(row).toMatchObject({ status: 'active', deleted_at: null });
    // The role is given in the same transaction: `user` unless the approver names another.
    expect(await rolesOf(kernel, pending.id)).toEqual([{ key: 'user', assigned_by: admin.id }]);
    expect(await all(kernel, 'kernel_outbox')).toEqual([
      expect.objectContaining({
        name: 'authz.role.assigned@1',
        payload: { userId: pending.id, roleKey: 'user', actorId: admin.id },
      }),
      expect.objectContaining({
        name: 'identity.user.approved@1',
        payload: {
          userId: pending.id,
          username: pending.username,
          approvedBy: admin.id,
          role: 'user',
        },
      }),
    ]);
  });

  it('refuses to approve your own account, and changes nothing (self-approval)', async () => {
    const { kernel, identity: id } = await identity.start();
    const me = await makeAdmin(kernel.pool, { status: 'pending' });
    await expect(id.approval.approve(actorOf(me), me.id)).rejects.toBeInstanceOf(Forbidden);
    const row = await rowOf(kernel, me.id);
    expect(row.status).toBe('pending');
    expect(await all(kernel, 'kernel_outbox')).toEqual([]);
  });

  it('lets two approvals at once succeed once and answer the other with 409', async () => {
    const { kernel, identity: id } = await identity.start();
    const a = await makeAdmin(kernel.pool);
    const b = await makeAdmin(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending' });
    const results = await Promise.allSettled([
      id.approval.approve(actorOf(a), pending.id),
      id.approval.approve(actorOf(b), pending.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: expect.any(Conflict) as unknown,
    });
    // One approval: one role assignment, one event each, and nothing from the loser.
    expect(await all(kernel, 'kernel_outbox')).toHaveLength(2);
    expect(await rolesOf(kernel, pending.id)).toHaveLength(1);
  });

  it('rolls back the status when the event cannot be written', async () => {
    const { kernel, identity: id } = await identity.start();
    const admin = await makeAdmin(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending' });
    await kernel.pool.query(`
      create function identity_test_fail() returns trigger language plpgsql as
        $$ begin raise exception 'outbox on fire'; end $$;
      create trigger identity_test_fail before insert on kernel_outbox
        for each row execute function identity_test_fail();`);
    await expect(id.approval.approve(actorOf(admin), pending.id)).rejects.toThrow();
    const row = await rowOf(kernel, pending.id);
    expect(row.status).toBe('pending');
  });
});

describe('reject', () => {
  it('rejects and soft-deletes, keeps the username reserved, and emits identity.user.rejected@1', async () => {
    const { kernel, identity: id } = await identity.start();
    const admin = await makeAdmin(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending', username: 'mallory' });

    expect(await id.approval.reject(actorOf(admin), pending.id)).toBe('rejected');

    const row = await rowOf(kernel, pending.id);
    expect(row.status).toBe('rejected');
    expect(row.deleted_at).toBeInstanceOf(Date);
    expect(await id.users.findByUsername('mallory')).toMatchObject({ status: 'rejected' });
    expect(await all(kernel, 'kernel_outbox')).toEqual([
      expect.objectContaining({
        name: 'identity.user.rejected@1',
        payload: { userId: pending.id, username: 'mallory', rejectedBy: admin.id },
      }),
    ]);
  });
});

describe('listPending', () => {
  it('lists pending accounts only, oldest first, in pages with a total', async () => {
    const { kernel, identity: id } = await identity.start();
    const admin = await makeAdmin(kernel.pool);
    const first = await makeUser(kernel.pool, { status: 'pending' });
    await makeUser(kernel.pool); // active
    await makeUser(kernel.pool, { status: 'rejected', deleted: true });
    const second = await makeUser(kernel.pool, { status: 'pending' });
    const third = await makeUser(kernel.pool, { status: 'pending' });

    const one = await id.approval.listPending(actorOf(admin), { page: 0, pageSize: 2 });
    const two = await id.approval.listPending(actorOf(admin), { page: 1, pageSize: 2 });

    expect(one.total).toBe(3);
    expect([...one.users, ...two.users].map((u) => u.id)).toEqual([first.id, second.id, third.id]);
    expect(Object.keys(one.users[0]!).sort()).toEqual([
      'avatarHash',
      'createdAt',
      'email',
      'id',
      'signIn',
      'username',
    ]);
    expect(one.users[0]!.signIn).toBeNull();
  });

  describe('what the provider sent (ADR 0059)', () => {
    const settings = {
      get: () =>
        Promise.resolve(
          settingsSchema.parse({
            oidcProviders: [
              {
                id: 'corp',
                displayName: 'Corp SSO',
                issuer: 'https://idp.example.org',
                clientId: 'divportal',
              },
            ],
          }),
        ),
    };
    const review = (over: Record<string, unknown> = {}) => ({
      displayName: 'Ada Lovelace',
      email: 'ada@example.org',
      emailVerified: false,
      claims: [{ name: 'voperson_id', value: 'ab12@community.example.org' }],
      ...over,
    });

    it('does not name the holder to an approver who may not read accounts [ASVS-8.2.3]', async () => {
      const { kernel, identity: id } = await identity.start({ settings });
      const role = await makeRole(kernel.pool, {
        permissions: ['core.identity.user.list-pending'],
      });
      const approver = await makeUser(kernel.pool);
      await makeRoleAssignment(kernel.pool, approver, role.key);
      await makeUser(kernel.pool, { username: 'holder', email: 'held@example.org' });
      const pending = await makeUser(kernel.pool, { status: 'pending', email: null });
      await makeAuthMethod(kernel.pool, pending, {
        provider: 'corp',
        reviewClaims: review({ email: 'held@example.org' }),
      });
      const { users } = await id.approval.listPending(actorOf(approver), {
        page: 0,
        pageSize: 10,
      });
      expect(users[0]!.signIn).toMatchObject({ addressInUse: true });
      expect(users[0]!.signIn).not.toHaveProperty('addressHeldBy');
    });
  });
});

describe('approve with a role', () => {
  it('gives the named role instead of the default, in one transaction with the status and the event', async () => {
    const { kernel, identity: id } = await identity.start();
    const admin = await makeAdmin(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending' });
    await id.approval.approve(actorOf(admin), pending.id, { role: 'reviewer' });
    expect(await rolesOf(kernel, pending.id)).toEqual([{ key: 'reviewer', assigned_by: admin.id }]);
    expect((await all(kernel, 'kernel_outbox')).map((e) => e.payload)).toEqual([
      { userId: pending.id, roleKey: 'reviewer', actorId: admin.id },
      expect.objectContaining({ approvedBy: admin.id, role: 'reviewer' }),
    ]);
  });

  it('rolls the approval back when the role assignment fails after the status changed', async () => {
    const { kernel, identity: id } = await identity.start();
    const admin = await makeAdmin(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending' });
    await kernel.pool.query(`
      create function identity_test_fail() returns trigger language plpgsql as
        $$ begin raise exception 'assignment on fire'; end $$;
      create trigger identity_test_fail before insert on authz_role_assignment
        for each row execute function identity_test_fail();`);
    await expect(id.approval.approve(actorOf(admin), pending.id)).rejects.toThrow();
    expect(await rowOf(kernel, pending.id)).toMatchObject({ status: 'pending' });
    expect(await rolesOf(kernel, pending.id)).toEqual([]);
    expect(await all(kernel, 'kernel_outbox')).toEqual([]);
  });

  it('is refused for an approver who may approve but not assign roles, and changes nothing', async () => {
    const { kernel, identity: id } = await identity.start();
    const approver = await makeUser(kernel.pool);
    const role = await makeRole(kernel.pool, {
      permissions: ['core.identity.user.approve', 'core.identity.user.reject'],
    });
    await makeRoleAssignment(kernel.pool, approver, role);
    const pending = await makeUser(kernel.pool, { status: 'pending' });
    await expect(id.approval.approve(actorOf(approver), pending.id)).rejects.toBeInstanceOf(
      Forbidden,
    );
    expect(await rowOf(kernel, pending.id)).toMatchObject({ status: 'pending' });
    expect(await rolesOf(kernel, pending.id)).toEqual([]);
    // Rejecting needs no role, so that approver may still reject.
    await expect(id.approval.reject(actorOf(approver), pending.id)).resolves.toBe('rejected');
  });
});

describe('the second check, with core.authz', () => {
  it('refuses a plain user and a user without roles on approve, reject and listPending, and changes nothing', async () => {
    const { kernel, identity: id } = await identity.start();
    const plain = await makeUser(kernel.pool);
    await makeRoleAssignment(kernel.pool, plain, 'user');
    const roleless = await makeUser(kernel.pool);
    const pending = await makeUser(kernel.pool, { status: 'pending' });
    for (const caller of [plain, roleless]) {
      const actor = actorOf(caller);
      await expect(id.approval.approve(actor, pending.id)).rejects.toBeInstanceOf(Forbidden);
      await expect(id.approval.reject(actor, pending.id)).rejects.toBeInstanceOf(Forbidden);
      await expect(
        id.approval.listPending(actor, { page: 0, pageSize: 10 }),
      ).rejects.toBeInstanceOf(Forbidden);
    }
    expect(await rowOf(kernel, pending.id)).toMatchObject({ status: 'pending', deleted_at: null });
    expect(await all(kernel, 'kernel_outbox')).toEqual([]);
  });
});
