// The two halves of the pages of brapi.germplasm must agree: `routes.ts` says who may open a path (the server),
// `index.ts` says what is shown (the web app), each behind a permission the module declares.
import { describe, expect, it } from 'vitest';
import manifest from '../module.ts';
import routes, { widgets } from './index.ts';
import { messages } from './messages.ts';
import { GERMPLASM_NAV, GERMPLASM_ROUTES } from './routes.ts';

describe('the pages of brapi.germplasm', () => {
  it('are the same in both halves and need a permission the module declares', () => {
    expect(routes.map((route) => route.path)).toEqual(GERMPLASM_ROUTES.map((route) => route.path));
    expect(manifest.contributes?.['ui.routes']).toEqual(GERMPLASM_ROUTES);
    expect(manifest.contributes?.['ui.nav']).toEqual(GERMPLASM_NAV);
    // Every component of brapi.germplasm's own sections (its page's and the study page's) is served.
    const sections = [
      ...((manifest.contributes?.['germplasm.section'] ?? []) as { component: string }[]),
      ...((manifest.contributes?.['study.section'] ?? []) as { component: string }[]),
      ...((manifest.contributes?.['ui.widget'] ?? []) as { component: string }[]),
    ];
    expect(Object.keys(widgets).sort()).toEqual(sections.map((s) => s.component).sort());
    const declared = new Set(Object.keys(manifest.permissions ?? {}));
    for (const entry of [...GERMPLASM_ROUTES, ...GERMPLASM_NAV])
      expect(declared.has(entry.permission!)).toBe(true);
  });

  it('have every text in English and German', () => {
    expect(Object.keys(messages.de!).sort()).toEqual(Object.keys(messages.en!).sort());
  });
});
