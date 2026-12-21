import { describe, expect, it } from 'vitest';
import { pathSchema, routeEntrySchema, themeEntrySchema, widgetEntrySchema } from './registries.ts';

describe('page paths', () => {
  it.each(['/', '/legal/:page', '/users/:id/roles'])('accept %s', (path) => {
    expect(pathSchema.safeParse(path).success).toBe(true);
  });

  it.each([
    '',
    '/docs/',
    '/a//b',
    '/..',
    '/a/../b',
    '/%2e%2e',
    '/a%2Fb',
    '/a\\b',
    '/a?x=1',
    `/${'a'.repeat(200)}`,
  ])('refuse %j', (path) => {
    expect(pathSchema.safeParse(path).success).toBe(false);
  });
});

describe('a page entry', () => {
  it('is a permission, or public with a reason', () => {
    expect(routeEntrySchema.safeParse({ path: '/x', permission: 'm.x.read' }).success).toBe(true);
    expect(
      routeEntrySchema.safeParse({ path: '/x', public: true, publicReason: 'Anyone may read it.' })
        .success,
    ).toBe(true);
  });

  it.each([
    ['neither', { path: '/x' }],
    ['public without a reason', { path: '/x', public: true }],
    ['a reason without public', { path: '/x', permission: 'm.x.read', publicReason: 'why' }],
    ['an unknown key', { path: '/x', permission: 'm.x.read', component: 'x' }],
  ])('refuses %s', (_name, entry) => {
    expect(routeEntrySchema.safeParse(entry).success).toBe(false);
  });
});

describe('widgets and themes', () => {
  it('check their shape', () => {
    expect(
      widgetEntrySchema.safeParse({
        id: 'pending',
        slot: 'dashboard',
        component: 'Pending',
        public: true,
      }).success,
    ).toBe(true);
    expect(
      widgetEntrySchema.safeParse({ id: 'pending', slot: 'dashboard', component: 'P' }).success,
    ).toBe(false);
    expect(
      themeEntrySchema.safeParse({ id: 'divportaldark', label: 'theme.dark', colorScheme: 'dark' })
        .success,
    ).toBe(true);
    expect(themeEntrySchema.safeParse({ id: 'x', label: 'x', colorScheme: 'sepia' }).success).toBe(
      false,
    );
  });
});

describe('a widget entry for the dashboard grid (M11)', () => {
  const base = {
    id: 'trends',
    slot: 'dashboard',
    component: 'Trends',
    permission: 'm.trends.read',
  };
  const grid = {
    w: 6,
    h: 4,
    minW: 3,
    maxW: 12,
    minH: 2,
    maxH: 8,
    default: { x: 0, y: 0, w: 6, h: 4 },
  };
  const parse = (extra: Record<string, unknown>) =>
    widgetEntrySchema.safeParse({ ...base, ...extra });
  const messages = (extra: Record<string, unknown>) => {
    const result = parse(extra);
    return result.success
      ? []
      : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  };

  it('accepts a grid of just a size, and one with every field', () => {
    expect(parse({ grid: { w: 4, h: 3 } }).success).toBe(true);
    expect(parse({ grid }).success).toBe(true);
    expect(parse({ grid: { w: 12, h: 50, minW: 12, maxW: 12 } }).success).toBe(true);
  });

  it.each([
    [
      'a minW above maxW',
      { grid: { ...grid, minW: 8, maxW: 5, w: 6, default: undefined } },
      'grid.minW',
    ],
    ['a w below its own minW', { grid: { ...grid, w: 2, default: undefined } }, 'grid.w'],
    [
      'a default that leaves the 12 columns',
      { grid: { ...grid, default: { x: 8, y: 0, w: 6, h: 4 } } },
      'grid.default',
    ],
    [
      'a default width outside its own limits',
      { grid: { ...grid, default: { x: 0, y: 0, w: 2, h: 4 } } },
      'grid.default.w',
    ],
    [
      'a default height outside its own limits',
      { grid: { ...grid, default: { x: 0, y: 0, w: 6, h: 9 } } },
      'grid.default.h',
    ],
    ['a width above the 12 columns', { grid: { w: 13, h: 3 } }, 'grid.w'],
    ['a zero height', { grid: { w: 4, h: 0 } }, 'grid.h'],
    ['a fractional width', { grid: { w: 4.5, h: 3 } }, 'grid.w'],
    ['an unknown key in the grid', { grid: { w: 4, h: 3, resizable: true } }, 'grid'],
    [
      'two defaults for a singleton (a default is one placement, not a list)',
      {
        grid: {
          w: 4,
          h: 3,
          singleton: true,
          default: [
            { x: 0, y: 0, w: 4, h: 3 },
            { x: 4, y: 0, w: 4, h: 3 },
          ],
        },
      },
      'grid.default',
    ],
    ['an icon that is not in the table', { icon: 'rocket' }, 'icon'],
    ['an icon named after a prototype key', { icon: 'constructor' }, 'icon'],
    [
      'a configSchema that is not a Zod schema',
      { configSchema: { type: 'object' } },
      'configSchema',
    ],
    ['an empty label', { label: '' }, 'label'],
    ['an id that is too long', { id: `a${'b'.repeat(100)}` }, 'id'],
  ])('refuses %s', (_name, extra, path) => {
    const found = messages(extra);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((line) => line.startsWith(path))).toBe(true);
  });
});
