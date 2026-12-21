import { describe, expect, it } from 'vitest';
import { sources } from '../../server/src/generated/profile.ts';
import { currentId, isBelow, type NavLike } from './lib/nav-tree.ts';

describe('isBelow', () => {
  const cases: [string, string, boolean][] = [
    ['/admin/users/pending', '/admin/users', true],
    ['/admin/users', '/admin/users', false],
    ['/admin/users-old', '/admin/users', false],
    ['/admin/users/:id', '/admin/users', true],
    ['/studies', '/', false],
    ['/', '/', false],
    ['/admin', '/admin/users', false],
  ];
  it.each(cases)('%s below %s is %s', (path, parent, expected) => {
    expect(isBelow(path, parent)).toBe(expected);
  });
});

describe('the navigation of the full profile', () => {
  const contributions = (registry: 'ui.nav' | 'ui.routes') =>
    sources.flatMap(({ manifest }) =>
      ((manifest.contributes?.[registry] ?? []) as Record<string, unknown>[]).map((value) => value),
    );
  const nav = contributions('ui.nav').map(
    (value) => ({ id: value.id, path: value.path, section: value.section }) as NavLike,
  );
  const pages = contributions('ui.routes').map((value) => value.path as string);

  it('has one current entry, never two, on every registered page, and one wherever a page is at or below an entry', () => {
    for (const page of pages) {
      const current = nav.filter((item) => currentId(nav, page) === item.id);
      expect(current.length, page).toBeLessThanOrEqual(1);
      const covered = nav.some((item) => item.path === page || isBelow(page, item.path));
      expect(current.length === 1, page).toBe(covered);
    }
  });
});
