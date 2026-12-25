// The two halves of the pages of brapi.phenotyping must agree: `routes.ts` says who may open a path (the server),
// `index.ts` says what is shown (the web app), each behind a permission the module declares.
import { describe, expect, it } from 'vitest';
import manifest from '../module.ts';
import routes, { widgets } from './index.ts';
import { messages } from './messages.ts';
import { PHENOTYPING_NAV, PHENOTYPING_ROUTES } from './routes.ts';

describe('the pages of brapi.phenotyping', () => {
  it('are the same in both halves and need a permission the module declares', () => {
    expect(routes.map((route) => route.path)).toEqual(
      PHENOTYPING_ROUTES.map((route) => route.path),
    );
    expect(manifest.contributes?.['ui.routes']).toEqual(PHENOTYPING_ROUTES);
    expect(manifest.contributes?.['ui.nav']).toEqual(PHENOTYPING_NAV);
    const declared = new Set(Object.keys(manifest.permissions ?? {}));
    for (const entry of [...PHENOTYPING_ROUTES, ...PHENOTYPING_NAV])
      expect(declared.has(entry.permission!)).toBe(true);
    // Every component of the module's page sections is served.
    const sections = ['study.section', 'germplasm.section', 'ui.widget'].flatMap(
      (registry) => (manifest.contributes?.[registry] ?? []) as { component: string }[],
    );
    expect(Object.keys(widgets).sort()).toEqual(sections.map((s) => s.component).sort());
  });

  it('have every text in English and German', () => {
    expect(Object.keys(messages.de!).sort()).toEqual(Object.keys(messages.en!).sort());
  });
});
