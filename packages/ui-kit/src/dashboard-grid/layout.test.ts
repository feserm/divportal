import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  moveTile,
  placeNew,
  removeTile,
  resizeTile,
  stackedOrder,
  visibleLayout,
  type GridTile,
} from './layout.ts';

const tile = (id: string, x: number, y: number, w: number, h: number, more = {}): GridTile => ({
  id,
  x,
  y,
  w,
  h,
  ...more,
});
const at = (tiles: readonly GridTile[], id: string) => {
  const found = tiles.find((candidate) => candidate.id === id)!;
  return [found.x, found.y, found.w, found.h];
};

describe('stackedOrder', () => {
  it.each([
    [
      'by row, then column',
      [tile('b', 4, 0, 4, 3), tile('a', 0, 0, 4, 3), tile('c', 0, 3, 4, 3)],
      'abc',
    ],
    [
      'a lower tile on the left comes after a higher one on the right',
      [tile('l', 0, 3, 4, 3), tile('r', 8, 0, 4, 3)],
      'rl',
    ],
    ['equal places keep the given order', [tile('p', 0, 0, 4, 3), tile('q', 0, 0, 4, 3)], 'pq'],
    ['nothing', [], ''],
  ])('%s', (_name, tiles, expected) => {
    expect(
      stackedOrder(tiles)
        .map((candidate) => candidate.id)
        .join(''),
    ).toBe(expected);
  });
});

describe('placeNew', () => {
  it.each([
    ['an empty dashboard', [], { x: 0, y: 0 }],
    [
      'below the lowest tile, at the left edge',
      [tile('a', 0, 0, 4, 3), tile('b', 4, 0, 4, 5)],
      { x: 0, y: 5 },
    ],
    ['below a tile that starts low', [tile('a', 8, 4, 4, 2)], { x: 0, y: 6 }],
  ])('%s', (_name, tiles, expected) => {
    expect(placeNew(tiles)).toEqual(expected);
  });
});

describe('moveTile', () => {
  const row = [tile('a', 0, 0, 4, 3), tile('b', 4, 0, 4, 3), tile('c', 8, 0, 4, 3)];

  it.each([
    [
      'right into a free column',
      'a',
      'right',
      [tile('a', 0, 0, 3, 3), tile('b', 6, 0, 2, 3)],
      [1, 0],
    ],
    ['left', 'b', 'left', [tile('a', 0, 0, 2, 3), tile('b', 3, 0, 2, 3)], [2, 0]],
  ] as const)('%s', (_name, id, direction, tiles, expected) => {
    const result = moveTile(tiles, id, direction);
    expect(result.ok).toBe(true);
    if (result.ok) expect([result.tile.x, result.tile.y]).toEqual(expected);
  });

  it.each([
    ['left of the first column', 'a', 'left'],
    ['right of the last column', 'c', 'right'],
    ['above the first row', 'a', 'up'],
    ['down from the last row, where it would rise again', 'a', 'down'],
  ] as const)('refuses %s', (_name, id, direction) => {
    const result = moveTile(row, id, direction);
    expect(result).toMatchObject({ ok: false, reason: 'edge' });
  });

  it('never leaves an overlap, a tile outside the grid, or a lost tile (property)', () => {
    const direction = fc.constantFrom('left', 'right', 'up', 'down' as const);
    fc.assert(
      fc.property(fc.array(direction, { minLength: 1, maxLength: 25 }), (steps) => {
        let tiles: GridTile[] = [
          tile('a', 0, 0, 4, 3),
          tile('b', 4, 0, 4, 2),
          tile('c', 8, 0, 4, 4),
          tile('d', 0, 3, 6, 2),
        ];
        for (const [index, step] of steps.entries()) {
          const result = moveTile(tiles, 'abcd'[index % 4]!, step);
          if (result.ok) tiles = result.tiles;
        }
        expect(tiles).toHaveLength(4);
        for (const one of tiles) {
          expect(one.x).toBeGreaterThanOrEqual(0);
          expect(one.x + one.w).toBeLessThanOrEqual(12);
          for (const other of tiles) {
            if (one === other) continue;
            const apart =
              one.x + one.w <= other.x ||
              other.x + other.w <= one.x ||
              one.y + one.h <= other.y ||
              other.y + other.h <= one.y;
            expect(apart).toBe(true);
          }
        }
      }),
    );
  });
});

describe('resizeTile', () => {
  const limits = { minW: 3, maxW: 8, minH: 2, maxH: 6 };
  const base = tile('a', 0, 0, 4, 3, limits);

  it.each([
    ['wider', [5, 3]],
    ['narrower', [3, 3]],
    ['taller', [4, 4]],
    ['shorter', [4, 2]],
  ] as const)('%s by one cell', (direction, size) => {
    const result = resizeTile([base], 'a', direction);
    expect(result.ok).toBe(true);
    if (result.ok) expect([result.tile.w, result.tile.h]).toEqual(size);
  });

  it.each([
    ['below the minimum width', tile('a', 0, 0, 3, 3, limits), 'narrower'],
    ['above the maximum width', tile('a', 0, 0, 8, 3, limits), 'wider'],
    ['below the minimum height', tile('a', 0, 0, 4, 2, limits), 'shorter'],
    ['above the maximum height', tile('a', 0, 0, 4, 6, limits), 'taller'],
    ['past the right edge of the grid', tile('a', 8, 0, 4, 3), 'wider'],
  ] as const)('refuses %s', (_name, one, direction) => {
    expect(resizeTile([one], 'a', direction)).toMatchObject({ ok: false, reason: 'limit' });
  });

  it('pushes the tile below down when it grows into it', () => {
    const stack = [tile('a', 0, 0, 4, 2), tile('b', 0, 2, 4, 2)];
    const result = resizeTile(stack, 'a', 'taller');
    expect(result.ok).toBe(true);
    if (result.ok) expect(at(result.tiles, 'b')).toEqual([0, 3, 4, 2]);
  });
});

describe('removeTile and visibleLayout', () => {
  it('lets the tiles below rise after a removal', () => {
    const tiles = removeTile([tile('a', 0, 0, 4, 2), tile('b', 0, 2, 4, 2)], 'a');
    expect(at(tiles, 'b')).toEqual([0, 0, 4, 2]);
  });

  it('never moves a tile sideways: the width a tile that draws nothing leaves stays free', () => {
    const row = [tile('p', 0, 0, 4, 3), tile('m', 4, 0, 4, 3), tile('d', 8, 0, 4, 3)];
    const shown = visibleLayout(row, new Set(['m']));
    expect(at(shown, 'p')).toEqual([0, 0, 4, 3]);
    expect(at(shown, 'd')).toEqual([8, 0, 4, 3]);
  });
});
