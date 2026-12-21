// The module as the kernel sees it: the authoriser it contributes (ADR 0005), and
// that it does not trust the roles an actor carries; no route reaches the system methods.
import { Forbidden, Unauthorized, type UserActor } from '@divportal/contracts';
import { makeRole, makeRoleAssignment } from '@divportal/testing';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { notesModule, useAuthz } from './test/harness.ts';

const harness = useAuthz();

const request = (actor: UserActor | { kind: 'anonymous' }, permission: string) => ({
  actor,
  permission,
  module: 'fix.notes',
  method: 'GET',
  path: '/notes',
  context: {},
});

describe('the kernel.authorizer entry', () => {
  it('is the one the kernel uses: 401 anonymous, 403 without the permission, through with it', async () => {
    const { kernel, authz } = await harness.start({
      modules: [notesModule()],
      cacheTtlMs: 0, // the role is added behind the service's back
    });
    void authz;
    const user = { id: randomUUID() };
    const actor: UserActor = {
      kind: 'user',
      userId: user.id,
      username: 'someone',
      roles: [],
      via: 'session',
    };
    const role = await makeRole(kernel.pool, { permissions: ['fix.notes.read'] });
    const authorize = kernel.authorizer as (r: unknown) => Promise<void>;

    await expect(
      authorize(request({ kind: 'anonymous' }, 'fix.notes.read')),
    ).rejects.toBeInstanceOf(Unauthorized);
    await expect(authorize(request(actor, 'fix.notes.read'))).rejects.toBeInstanceOf(Forbidden);
    await makeRoleAssignment(kernel.pool, user, role);
    await expect(authorize(request(actor, 'fix.notes.read'))).resolves.toBeUndefined();
    await expect(authorize(request(actor, 'fix.notes.approve'))).rejects.toBeInstanceOf(Forbidden);
  });

  it('does not trust the roles the actor carries', async () => {
    const { kernel } = await harness.start({ modules: [notesModule()] });
    const claims: UserActor = {
      kind: 'user',
      userId: randomUUID(),
      username: 'liar',
      roles: ['admin'],
      via: 'session',
    };
    const authorize = kernel.authorizer as (r: unknown) => Promise<void>;
    await expect(authorize(request(claims, 'fix.notes.read'))).rejects.toBeInstanceOf(Forbidden);
  });
});

describe('the system methods (ADR 0015)', () => {
  // `listHoldersAsSystem`, `assignRoleAsSystem` and `removeAllAssignments` check no permission, so no
  // route may reach them.
  it('are not named in any route file of any module', () => {
    const modulesDir = join(fileURLToPath(new URL('..', import.meta.url)));
    const offenders: string[] = [];
    for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      for (const file of readdirSync(join(modulesDir, entry.name))) {
        if (!/^routes(\..*)?\.ts$/.test(file) || file.endsWith('.test.ts')) continue;
        const source = readFileSync(join(modulesDir, entry.name, file), 'utf8');
        if (/listHoldersAsSystem|assignRoleAsSystem|removeAllAssignments/.test(source)) {
          offenders.push(`${entry.name}/${file}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
