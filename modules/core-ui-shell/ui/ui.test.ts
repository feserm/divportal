// The two halves of the shell's pages must agree: `routes.ts` says who may open a path (the server),
// `index.ts` says what is shown there (the web app). A module that adds pages gets the same test.
import { describe, expect, it } from 'vitest';
import { SHELL_ROUTES } from './routes.ts';

describe('the pages of the shell', () => {
  it('are public with a reason, or need a permission (the administration pages and the About page)', () => {
    for (const route of SHELL_ROUTES) {
      if (route.public) {
        expect(route.publicReason?.length, route.path).toBeGreaterThan(10);
      } else if (route.path === '/about') {
        // The one page that is not administration and not public: every signed-in person holds it (ADR-0045).
        expect(route.permission).toBe('core.ui-shell.about.read');
      } else {
        expect(route.permission, route.path).toMatch(/^core\.(authz|settings)\./);
        expect(route.path, route.path).toMatch(/^\/admin\//);
      }
    }
  });

  it('keep every administration page behind a permission, so a plain User gets none of them', () => {
    const admin = SHELL_ROUTES.filter((route) => route.path.startsWith('/admin'));
    expect(admin.length).toBeGreaterThan(4);
    expect(admin.every((route) => route.public !== true)).toBe(true);
    // Reading the terms of a vocabulary is self-service, so a page that needs only that would open to everyone.
    expect(admin.map((route) => route.permission)).not.toContain('core.settings.vocabulary.read');
  });
});
