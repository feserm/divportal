// The two halves of the pages of brapi.core must agree: `routes.ts` says who may open a path (the server), `index.ts`
// says what is shown (the web app), each behind a permission the module declares.
import { describe, expect, it } from 'vitest';
import manifest from '../module.ts';
import routes, { widgets } from './index.ts';
import { EXPLORE_NAV, EXPLORE_ROUTES } from './routes.ts';

describe('the pages of brapi.core', () => {
  it('are the same in both halves and need a permission the module declares', () => {
    expect(routes.map((route) => route.path)).toEqual(EXPLORE_ROUTES.map((route) => route.path));
    // Every component of brapi.core's own study sections and of its tile is served by the browser half.
    const parts = [
      ...((manifest.contributes?.['study.section'] ?? []) as { component: string }[]),
      ...((manifest.contributes?.['ui.widget'] ?? []) as { component: string }[]),
    ];
    expect(Object.keys(widgets).sort()).toEqual(parts.map((part) => part.component).sort());
    expect(manifest.contributes?.['ui.routes']).toEqual(EXPLORE_ROUTES);
    expect(manifest.contributes?.['ui.nav']).toEqual(EXPLORE_NAV);
    const declared = new Set(Object.keys(manifest.permissions ?? {}));
    for (const entry of [...EXPLORE_ROUTES, ...EXPLORE_NAV]) {
      expect(declared.has(entry.permission!)).toBe(true);
    }
  });
});
