// The two halves of the page of brapi.client must agree: `routes.ts` says who may open a path and which widgets
// exist (the server), `index.ts` says what is shown (the web app), each behind a permission the module declares.
import { describe, expect, it } from 'vitest';
import manifest from '../module.ts';
import routes, { widgets } from './index.ts';
import { BRAPI_NAV, BRAPI_ROUTES, BRAPI_WIDGETS } from './routes.ts';

describe('the pages of brapi.client', () => {
  it('are the same in both halves and need a permission the module declares', () => {
    expect(routes.map((route) => route.path)).toEqual(BRAPI_ROUTES.map((route) => route.path));
    expect(Object.keys(widgets)).toEqual(BRAPI_WIDGETS.map((widget) => widget.component));
    expect(manifest.contributes?.['ui.routes']).toEqual(BRAPI_ROUTES);
    expect(manifest.contributes?.['ui.nav']).toEqual(BRAPI_NAV);
    expect(manifest.contributes?.['ui.widget']).toEqual(BRAPI_WIDGETS);
    const declared = new Set(Object.keys(manifest.permissions ?? {}));
    for (const entry of [...BRAPI_ROUTES, ...BRAPI_NAV, ...BRAPI_WIDGETS]) {
      expect(declared.has(entry.permission!)).toBe(true);
    }
  });
});
