import type { Actor } from '@divportal/contracts';
import { ANONYMOUS } from '@divportal/contracts';
import { KernelStartupError } from '@divportal/kernel';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { REGISTRIES } from '../registries.ts';
import { createNavigationService } from './navigation.ts';

type Entries = Partial<Record<keyof typeof REGISTRIES, unknown[]>>;

const user: Actor = { kind: 'user', userId: 'u1', via: 'session' } as never;
const holders = (...granted: string[]) => ({
  can: (actor: Actor, permission: string) =>
    Promise.resolve(actor.kind === 'user' && granted.includes(permission)),
});

function service(entries: Entries, declared: string[], authz = holders()) {
  const parsed = Object.fromEntries(
    Object.entries(REGISTRIES).map(([name, schema]) => [
      name,
      (entries[name as keyof typeof REGISTRIES] ?? []).map((entry) => schema.parse(entry)),
    ]),
  );
  return createNavigationService(
    {
      registry: (name) => parsed[name] ?? [],
      registryEntries: (name) => (parsed[name] ?? []).map((value) => ({ module: 'm', value })),
      permissions: declared.map((id) => ({ id, module: 'm', description: id })),
      // Gating has its own test over a real kernel (module-gating-routes.test.ts): here every module is on.
      modules: { states: () => Promise.resolve([{ id: 'm', state: 'on' }]) } as never,
      capabilities: { snapshot: () => Promise.resolve(undefined) } as never,
    },
    authz,
  );
}

const pages = [
  { path: '/', public: true, publicReason: 'start page' },
  { path: '/profile', permission: 'm.profile.read' },
  { path: '/admin/users', permission: 'm.user.manage' },
  { path: '/admin/users/:id', permission: 'm.user.manage' },
];
const nav = [
  { id: 'home', label: 'nav.home', path: '/', section: 'main', order: 0, public: true },
  {
    id: 'profile',
    label: 'nav.profile',
    path: '/profile',
    section: 'account',
    permission: 'm.profile.read',
  },
  {
    id: 'users',
    label: 'nav.users',
    path: '/admin/users',
    section: 'admin',
    order: 10,
    permission: 'm.user.manage',
  },
];
const declared = ['m.profile.read', 'm.user.manage'];

describe('navigation(actor)', () => {
  const shell = service({ 'ui.routes': pages, 'ui.nav': nav }, declared, holders('m.profile.read'));

  it('lists only public pages and links for an anonymous caller', async () => {
    const result = await shell.navigation(ANONYMOUS);
    expect(result.routes).toEqual(['/']);
    expect(result.nav.map((entry) => entry.id)).toEqual(['home']);
  });

  it('lists what a role may open, and no administration for a plain user', async () => {
    const result = await shell.navigation(user);
    expect(result.routes).toEqual(['/', '/profile']);
    expect(result.nav.map((entry) => entry.id)).toEqual(['home', 'profile']);
    expect(JSON.stringify(result)).not.toContain('admin');
  });

  it('lists the administration for a caller who holds its permission, pages with parameters included', async () => {
    const admin = service({ 'ui.routes': pages, 'ui.nav': nav }, declared, holders(...declared));
    const result = await admin.navigation(user);
    expect(result.routes).toEqual(['/', '/admin/users', '/admin/users/:id', '/profile']);
    // The shell's sections keep their fixed order (account before admin), whatever the orders of their entries.
    expect(result.nav.map((entry) => entry.id)).toEqual(['home', 'profile', 'users']);
  });

  it('hides a link whose own permission is missing even when the page is open', async () => {
    const result = await service(
      {
        'ui.routes': [{ path: '/x', public: true, publicReason: 'open page' }],
        'ui.nav': [{ id: 'x', label: 'x', path: '/x', section: 's', permission: 'm.user.manage' }],
      },
      declared,
    ).navigation(user);
    expect(result.routes).toEqual(['/x']);
    expect(result.nav).toEqual([]);
  });

  describe('the grid fields of a widget (M11)', () => {
    const old = { id: 'old', slot: 'dashboard', component: 'Old', order: 10, public: true };
    const placed = {
      id: 'placed',
      slot: 'dashboard',
      component: 'Placed',
      order: 20,
      permission: 'm.profile.read',
      grid: { w: 6, h: 4, minW: 3, default: { x: 0, y: 0, w: 6, h: 4 } },
      label: 'widget.placed',
      description: 'widget.placed.about',
      icon: 'list',
      configSchema: z.object({ range: z.string().default('1y') }),
    };
    const shell = service({ 'ui.widget': [old, placed] }, declared, holders('m.profile.read'));

    it('lists them for a widget the caller may see, with the JSON Schema of its configuration', async () => {
      const result = await shell.navigation(user);
      expect(result.widgets[1]).toStrictEqual({
        id: 'placed',
        slot: 'dashboard',
        component: 'Placed',
        order: 20,
        grid: { w: 6, h: 4, minW: 3, default: { x: 0, y: 0, w: 6, h: 4 } },
        label: 'widget.placed',
        description: 'widget.placed.about',
        icon: 'list',
        configSchema: {
          type: 'object',
          properties: { range: { type: 'string', default: '1y' } },
        },
      });
    });

    it('says nothing about a widget the caller may not see', async () => {
      const result = await service({ 'ui.widget': [old, placed] }, declared, holders()).navigation(
        user,
      );
      expect(result.widgets.map((widget) => widget.id)).toEqual(['old']);
      expect(JSON.stringify(result)).not.toContain('widget.placed');
    });
  });
});

describe('the start-up checks', () => {
  const fails = (entries: Entries, declaredPermissions: string[] = declared) =>
    expect(() => service(entries, declaredPermissions)).toThrow(KernelStartupError);

  it('refuses a permission no module declares', () => {
    fails({ 'ui.routes': [{ path: '/x', permission: 'm.typo.read' }] });
    fails({
      'ui.routes': [{ path: '/', public: true, publicReason: 'r' }],
      'ui.nav': [{ id: 'x', label: 'x', path: '/', section: 's', permission: 'm.typo.read' }],
    });
    fails({ 'ui.widget': [{ id: 'w', slot: 's', component: 'W', permission: 'm.typo.read' }] });
  });

  it('refuses a link to a page nobody registered', () => {
    fails({ 'ui.routes': [], 'ui.nav': [nav[0]] });
  });
});
