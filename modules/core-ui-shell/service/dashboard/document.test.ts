// The dashboard document (M11 sprint 1): table-driven cases for every repair of plan §3, and fast-check properties
// for what must hold for any input. Pure functions: no database, no clock.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_DOCUMENT_BYTES, MAX_ITEMS } from '../../grid.ts';
import { widgetEntrySchema } from '../../registries.ts';
import {
  defaultDashboard,
  parseDashboard,
  serialiseDashboard,
  type DashboardItem,
  type PlaceableWidget,
} from './document.ts';

const trendsConfig = z.object({
  range: z.enum(['3m', '6m', '1y', '2y', 'all']).default('1y'),
  service: z.string().max(40).optional(),
  hidden: z.array(z.string().max(20)).max(5).default([]),
});
const notesConfig = z.object({ text: z.string().max(380).default('') });

const entries: PlaceableWidget[] = [
  { id: 'fix.card', slot: 'dashboard', component: 'Card', order: 20, permission: 'p.card' },
  {
    id: 'fix.trends',
    slot: 'dashboard',
    component: 'Trends',
    order: 10,
    public: true,
    grid: { w: 6, h: 4, minW: 3, maxW: 12, minH: 2, maxH: 8, default: { x: 0, y: 0, w: 6, h: 4 } },
    configSchema: trendsConfig,
  },
  {
    id: 'fix.single',
    slot: 'dashboard',
    component: 'Single',
    order: 5,
    permission: 'p.single',
    grid: { w: 3, h: 2, singleton: true, default: { x: 6, y: 0, w: 3, h: 2 } },
  },
  {
    id: 'fix.notes',
    slot: 'dashboard',
    component: 'Notes',
    order: 30,
    public: true,
    grid: { w: 2, h: 1 },
    configSchema: notesConfig,
  },
  { id: 'fix.bell', slot: 'header', component: 'Bell', order: 1, public: true },
  { id: 'fix.admin', slot: 'dashboard', component: 'Admin', order: 40, permission: 'p.admin' },
].map((entry) => widgetEntrySchema.parse(entry));

const granted = new Set(['p.card', 'p.single']);
const may = (entry: PlaceableWidget) => entry.public === true || granted.has(entry.permission!);
const context = { entries, may };

const tile = (over: Partial<DashboardItem> = {}): DashboardItem => ({
  id: 'abcd',
  widget: 'fix.trends',
  x: 0,
  y: 0,
  w: 6,
  h: 4,
  config: { range: '1y', hidden: [] },
  ...over,
});
const doc = (...items: unknown[]) => ({ version: 1, items });
const raw = (over: Record<string, unknown> = {}) => ({ ...tile(), ...over });

const defaultIds = () => defaultDashboard(entries, may).map((item) => item.widget);

describe('the default dashboard', () => {
  it('leaves out a widget the caller may not see, a header widget and a card with no placement', () => {
    expect(
      defaultDashboard(entries, (entry) => entry.id === 'fix.trends').map((i) => i.widget),
    ).toEqual(['fix.trends']);
    expect(defaultIds()).not.toContain('fix.bell');
    expect(defaultIds()).not.toContain('fix.card');
  });
});

describe('parseDashboard: a document that cannot be read becomes the default', () => {
  it.each([
    ['null', null],
    ['a string', 'dashboard'],
    ['an array', []],
    ['no items', { version: 1 }],
    ['a fractional version', { version: 1.5, items: [] }],
    ['a tile that is not an object', doc('x')],
    ['a tile whose config is not an object', doc(raw({ config: 'x' }))],
    ['a tile with an over-long id', doc(raw({ id: 'x'.repeat(65) }))],
    [
      'a hundred and one tiles',
      doc(...Array.from({ length: 101 }, (_, i) => raw({ id: `t${i}aa` }))),
    ],
    ['a very large list', doc(...Array.from({ length: 100_000 }, () => raw()))],
  ])('%s', (_name, input) => {
    const result = parseDashboard(input, context);
    expect(result).toMatchObject({ reset: true, resetReason: 'invalid', dropped: [] });
    expect(result.items).toEqual(defaultDashboard(entries, may));
  });

  it('refuses a version it does not know and says it is newer, instead of guessing', () => {
    expect(parseDashboard({ version: 2, items: [raw()] }, context)).toMatchObject({
      reset: true,
      resetReason: 'newer-version',
      items: defaultDashboard(entries, may),
    });
    expect(parseDashboard({ version: 2, items: 'whatever' }, context).resetReason).toBe(
      'newer-version',
    );
  });

  it('replaces a document of more than 20 tiles by the default', () => {
    const items = Array.from({ length: MAX_ITEMS + 1 }, (_, i) =>
      raw({ id: `tile${i}`, y: i * 5 }),
    );
    expect(parseDashboard(doc(...items), context)).toMatchObject({
      reset: true,
      resetReason: 'too-many-items',
    });
    expect(parseDashboard(doc(...items.slice(0, MAX_ITEMS)), context).reset).toBe(false);
  });
});

describe('parseDashboard: what it drops, with a reason', () => {
  it.each([
    ['a widget no module offers any more', raw({ widget: 'fix.gone' }), 'unknown-widget'],
    ['a widget the caller may not see', raw({ widget: 'fix.admin' }), 'not-permitted'],
    ['an id that is too short', raw({ id: 'abc' }), 'invalid-item'],
  ])('%s', (_name, input, reason) => {
    const result = parseDashboard(doc(input, raw({ id: 'keep', y: 10 })), context);
    expect(result.reset).toBe(false);
    expect(result.items.map((item) => item.id)).toEqual(['keep']);
    expect(result.dropped).toHaveLength(1);
    expect(result.dropped[0]!.reason).toBe(reason);
  });
});

describe('serialiseDashboard', () => {
  it('throws a RangeError rather than produce a document over 8 KiB', () => {
    const big = Array.from({ length: 20 }, (_, i) =>
      tile({ id: `big${i}aa`, config: { text: 'x'.repeat(400) } }),
    );
    expect(() => serialiseDashboard(big)).toThrow(RangeError);
  });
});

// ---- properties -------------------------------------------------------------------------------------------

const SEED = 20261020;
const RUNS = 300;

// Numbers that JSON can carry: the stored document is JSON, so these are what a repair has to deal with.
const number = fc.oneof(
  fc.integer({ min: -3, max: 14 }),
  fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }),
  fc.double({ min: -50, max: 50, noNaN: true }),
);
const junkNumber = fc.oneof(
  number,
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
  fc.string({ maxLength: 3 }),
  fc.constant(null),
);
const identifier = fc.oneof(
  fc.stringMatching(/^[a-z0-9]{4,12}$/),
  fc.constantFrom('aaaa', 'bbbb', 'cccc'),
  fc.string({ maxLength: 70 }),
);
const widget = fc.constantFrom(
  'fix.card',
  'fix.trends',
  'fix.single',
  'fix.notes',
  'fix.bell',
  'fix.admin',
  'fix.gone',
);
const config = fc.oneof(
  fc.constant({}),
  fc.record({ range: fc.oneof(fc.constantFrom('3m', '1y', 'all'), fc.string({ maxLength: 8 })) }),
  fc.record({ text: fc.string({ maxLength: 500 }) }),
  fc.dictionary(fc.string({ maxLength: 6 }), fc.jsonValue({ maxDepth: 2 }), { maxKeys: 6 }),
);
const junkConfig = fc.oneof(config, fc.jsonValue({ maxDepth: 3 }), fc.string(), fc.constant(null));
const rawTile = fc.record({
  id: identifier,
  widget,
  x: number,
  y: number,
  w: number,
  h: number,
  config,
});
const junkTile = fc.record({
  id: identifier,
  widget,
  x: junkNumber,
  y: junkNumber,
  w: junkNumber,
  h: junkNumber,
  config: junkConfig,
});
// Mostly documents of the right shape (so the repairs run), some with the wrong one (so the reset runs).
const rawDoc = fc.record({ version: fc.constant(1), items: fc.array(rawTile, { maxLength: 24 }) });
const junkDoc = fc.record({
  version: fc.oneof(fc.constant(1), fc.integer({ min: -2, max: 4 }), fc.constant('1')),
  items: fc.array(junkTile, { maxLength: 30 }),
});
const anything = fc.oneof(
  { weight: 8, arbitrary: rawDoc },
  { weight: 2, arbitrary: junkDoc },
  { weight: 2, arbitrary: fc.anything({ maxDepth: 3 }) },
  { weight: 1, arbitrary: fc.jsonValue({ maxDepth: 4 }) },
);

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const byId = new Map(entries.map((entry) => [entry.id, entry]));

function expectValid(items: DashboardItem[]) {
  expect(items.length).toBeLessThanOrEqual(MAX_ITEMS);
  expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  const singles = new Set<string>();
  for (const item of items) {
    expect(item.id).toMatch(/^[a-z0-9]{4,12}$/);
    const entry = byId.get(item.widget)!;
    expect(entry.slot).toBe('dashboard');
    expect(may(entry)).toBe(true);
    if (entry.grid?.singleton) {
      expect(singles.has(entry.id)).toBe(false);
      singles.add(entry.id);
    }
    for (const value of [item.x, item.y, item.w, item.h])
      expect(Number.isInteger(value)).toBe(true);
    expect(item.x).toBeGreaterThanOrEqual(0);
    expect(item.x + item.w).toBeLessThanOrEqual(12);
    expect(item.y).toBeGreaterThanOrEqual(0);
    expect(item.w).toBeGreaterThanOrEqual(entry.grid?.minW ?? 1);
    expect(item.w).toBeLessThanOrEqual(Math.min(entry.grid?.maxW ?? 12, 12));
    expect(item.h).toBeGreaterThanOrEqual(entry.grid?.minH ?? 1);
    expect(item.h).toBeLessThanOrEqual(entry.grid?.maxH ?? 50);
    expect(bytesOf(item.config)).toBeLessThanOrEqual(400);
    if (entry.configSchema) expect(entry.configSchema.safeParse(item.config).success).toBe(true);
    else expect(item.config).toEqual({});
  }
  for (const [i, a] of items.entries()) {
    for (const b of items.slice(i + 1)) {
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      expect(apart).toBe(true);
    }
  }
  expect(bytesOf(serialiseDashboard(items))).toBeLessThanOrEqual(MAX_DOCUMENT_BYTES);
}

describe('properties (fast-check)', () => {
  it('any input parses without throwing, into a dashboard that is valid, fits the grid and the cap', () => {
    fc.assert(
      fc.property(anything, (input) => {
        const result = parseDashboard(input, context);
        expectValid(result.items);
        if (result.reset) expect(result.items).toEqual(defaultDashboard(entries, may));
      }),
      { numRuns: RUNS, seed: SEED },
    );
  });

  it('parse(serialise(x)) equals x for every valid dashboard', () => {
    fc.assert(
      fc.property(rawDoc, (input) => {
        const valid = parseDashboard(input, context);
        const back = parseDashboard(serialiseDashboard(valid.items), context);
        expect(back).toEqual({ items: valid.items, dropped: [], reset: false });
      }),
      { numRuns: RUNS, seed: SEED },
    );
  });
});
