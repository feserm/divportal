// GET /ui/navigation (core.ui-shell, ADR-0027): the links and pages a caller may use, decided on the
// server from the registries and the caller's permissions. A fixture module contributes one page and
// one link behind a permission and one open page; the same checks run under `/` and under a base path
// of three segments (defect 11).
import { defineModule } from '@divportal/kernel';
import { describe, expect, it } from 'vitest';
import { useIdentityApp } from './testing/identity-app.ts';

const MANAGE = 'fixture.pages.manage';
const pages = defineModule({
  id: 'fixture.pages',
  version: '1.0.0',
  permissions: { [MANAGE]: { description: 'Open the fixture admin page' } },
  contributes: {
    'ui.routes': [
      { path: '/fixture/open', public: true, publicReason: 'A page anyone may read.' },
      { path: '/fixture/admin', permission: MANAGE },
      { path: '/fixture/admin/:id', permission: MANAGE },
    ],
    'ui.nav': [
      {
        id: 'fixture.open',
        label: 'fixture.open',
        path: '/fixture/open',
        section: 'fixture',
        public: true,
      },
      {
        id: 'fixture.admin',
        label: 'fixture.admin',
        path: '/fixture/admin',
        section: 'fixture',
        permission: MANAGE,
      },
    ],
  },
});

// What core.ui-shell, core.identity and the registry modules open to anybody (their public pages), and what a signed-in user
// holds on top. The fixture module's own pages are added by each test.
const PUBLIC_PAGES = [
  '/',
  '/docs',
  '/forgot-password',
  '/legal/:page',
  '/link-sign-in',
  '/login',
  '/register',
  '/reset-password',
  '/setup',
  '/verify-email',
];
const sorted = (...paths: string[]) => paths.sort();

interface Navigation {
  nav: { id: string; path: string }[];
  routes: string[];
  themes: { id: string }[];
}

const harness = useIdentityApp();

describe.each(['/a/b/c'])('GET /ui/navigation under BASE_PATH %s', (basePath) => {
  const start = (extra: { permissions?: string[] } = {}) =>
    harness.start({
      basePath,
      extraModules: [
        { id: 'fixture.pages', manifest: pages, requires: ['@divportal/core-ui-shell'] },
      ],
      ...extra,
    });

  it('lists only the public pages for an anonymous caller, and says nothing is cached', async () => {
    const app = await start();
    const reply = await app.get('/ui/navigation');
    expect(reply.status).toBe(200);
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
    const body = reply.body as Navigation;
    expect(body.routes).toEqual(sorted(...PUBLIC_PAGES, '/fixture/open'));
    // The section `main` first, then the footer's links (the API documentation).
    expect(body.nav.map((entry) => entry.id)).toEqual(['home', 'fixture.open', 'docs']);
    expect(body.themes.map((theme) => theme.id)).toEqual(['divportallight', 'divportaldark']);
    expect(JSON.stringify(body)).not.toMatch(/admin/i);
  });

  it('shows a plain user no page or link behind a permission they lack', async () => {
    const app = await start();
    const { cookie } = await app.signedIn('plain');
    const body = (await app.get('/ui/navigation', { cookie })).body as Navigation;
    // A plain user also has the profile page and its link (core.identity.profile.read), and the inbox and
    // the notification settings (core.notifications, M5 sprint 4).
    expect(body.routes).toEqual(
      sorted(
        ...PUBLIC_PAGES,
        // The About page (core.ui-shell, ADR-0045): every signed-in person holds its permission.
        '/about',
        '/fixture/open',
        '/profile',
        '/inbox',
        '/profile/notifications',
      ),
    );
    expect(body.nav.map((entry) => entry.id)).toContain('account.profile');
    expect(body.nav.map((entry) => entry.id)).not.toContain('fixture.admin');
    expect(JSON.stringify(body)).not.toContain('/fixture/admin');
  });
});
