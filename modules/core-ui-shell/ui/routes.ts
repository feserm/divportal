// The server half of the shell's own pages: who may open them. Plain data, so the manifest can use it
// without loading Svelte. The browser half (`./index.ts`) lists the same paths with their components,
// and a test checks that the two agree.
import type { NavEntry, RouteEntry } from '../registries.ts';

/**
 * The administration pages of roles and settings. They are the shell's because `core.authz` and `core.settings`
 * cannot contribute pages: the shell depends on both, and an optional peer counts as an edge of the module
 * graph, so a contribution from either would be a cycle. Each needs the permission of the routes it reads; a
 * change is checked again by the route it calls.
 */
export const ADMIN_ROUTES: RouteEntry[] = [
  { path: '/admin/roles', permission: 'core.authz.role.read' },
  { path: '/admin/settings', permission: 'core.settings.read' },
  { path: '/admin/settings/branding', permission: 'core.settings.read' },
  { path: '/admin/settings/secrets', permission: 'core.settings.read' },
  // Reading terms is self-service (forms need them); this page is for changing them.
  { path: '/admin/settings/vocabularies', permission: 'core.settings.vocabulary.write' },
  { path: '/admin/settings/:module', permission: 'core.settings.read' },
  // The state of every module and the operator's switch (DivPortal ADR-0003).
  { path: '/admin/modules', permission: 'core.settings.read' },
];

export const SHELL_ROUTES: RouteEntry[] = [
  ...ADMIN_ROUTES,
  {
    path: '/',
    public: true,
    publicReason: 'The start page is the first thing a visitor sees, signed in or not.',
  },
  {
    path: '/legal/:page',
    public: true,
    publicReason: 'Terms, privacy policy and imprint must be readable without signing in.',
  },
  // Any signed-in person has the permission through the role `user` (ADR-0045).
  { path: '/about', permission: 'core.ui-shell.about.read' },
  {
    path: '/docs',
    public: true,
    publicReason: 'The documentation of the public API is public by design.',
  },
];

export const SHELL_NAV: NavEntry[] = [
  {
    id: 'home',
    label: 'nav.home',
    path: '/',
    icon: 'home',
    section: 'main',
    order: 0,
    public: true,
  },
  {
    id: 'docs',
    label: 'nav.docs',
    path: '/docs',
    icon: 'book',
    section: 'footer',
    order: 900,
    public: true,
  },
  {
    id: 'about',
    label: 'nav.about',
    path: '/about',
    icon: 'info',
    section: 'footer',
    order: 950,
    permission: 'core.ui-shell.about.read',
  },
  {
    id: 'admin.roles',
    label: 'nav.admin.roles',
    path: '/admin/roles',
    icon: 'lock',
    section: 'admin',
    order: 30,
    permission: 'core.authz.role.read',
  },
  {
    id: 'admin.settings',
    label: 'nav.admin.settings',
    path: '/admin/settings',
    icon: 'cog',
    section: 'admin',
    order: 40,
    permission: 'core.settings.read',
  },
  {
    id: 'admin.modules',
    label: 'nav.admin.modules',
    path: '/admin/modules',
    icon: 'cog',
    section: 'admin',
    order: 45,
    permission: 'core.settings.read',
  },
];
