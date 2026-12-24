// Statistics with known answers (DivPortal ADR-0009, section 4). The quantiles are R's `quantile(x, type = 7)`.
import { describe, expect, it } from 'vitest';
import { box, extremes, histogram, summarise } from './statistics.ts';

describe('summarise', () => {
  it.each([
    // values, q1, median, q3, mean, sd
    [[5], 5, 5, 5, 5, null],
    [[1, 2], 1.25, 1.5, 1.75, 1.5, 0.707107],
    [[1, 2, 3, 4], 1.75, 2.5, 3.25, 2.5, 1.290994],
    // odd n, with a tie
    [[3, 1, 4, 1, 5], 1, 3, 4, 2.8, 1.788854],
    // even n, with ties
    [[2, 4, 4, 4, 5, 5, 7, 9], 4, 4.5, 5.5, 5, 2.13809],
  ])('of %j', (values, q1, median, q3, mean, sd) => {
    const summary = summarise(values, { missing: 2, notNumeric: 1 });
    expect(summary).toMatchObject({
      n: values.length,
      missing: 2,
      notNumeric: 1,
      q1,
      median,
      q3,
      min: Math.min(...values),
      max: Math.max(...values),
    });
    expect(summary.mean).toBeCloseTo(mean, 6);
    if (sd === null) expect(summary.sd).toBeNull();
    else expect(summary.sd).toBeCloseTo(sd, 5);
  });

  it('has no numbers without values', () => {
    expect(summarise([])).toMatchObject({ n: 0, mean: null, sd: null, median: null });
  });
});

describe('histogram', () => {
  it.each([
    // Sturges: n = 10 gives 5 equal bins of 1.9 over [1, 10.5], the last closed on both ends.
    [
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10.5],
      [2, 2, 2, 2, 2],
      [1, 2.9],
    ],
    // Integers wider than k = 4 bins: equal bins of 1.
    [
      [1, 2, 2, 3, 5],
      [1, 2, 1, 1],
      [1, 2],
    ],
    // Integers within k: one bin per integer.
    [
      [1, 2, 2, 3, 3, 3],
      [1, 2, 3],
      [1, 2],
    ],
    // All equal: one bin.
    [[4, 4, 4], [3], [4, 4]],
  ])('of %j', (values, counts, [from, to]) => {
    const bins = histogram(values);
    expect(bins.map((bin) => bin.count)).toEqual(counts);
    expect(bins[0]!.from).toBeCloseTo(from!, 9);
    expect(bins[0]!.to).toBeCloseTo(to!, 9);
  });

  it('never has more than 30 bins', () => {
    const values = Array.from({ length: 5000 }, (_, i) => i / 7);
    expect(histogram(values).length).toBeLessThanOrEqual(30);
  });
});

describe('box', () => {
  it("has Tukey's whiskers and the outliers beyond them", () => {
    const points = [1, 2, 3, 4, 100].map((value) => ({ value, label: `u${value}` }));
    expect(box(points)).toEqual({
      n: 5,
      low: 1,
      q1: 2,
      median: 3,
      q3: 4,
      high: 4,
      outliers: [{ value: 100, label: 'u100' }],
    });
    expect(box([])).toBeNull();
  });
});

describe('extremes', () => {
  const items = [
    { item: 'a', value: 9 },
    { item: 'b', value: 8 },
    { item: 'c', value: 8 },
    { item: 'd', value: 7 },
    { item: 'e', value: null },
  ];
  it.each<[number, 'asc' | 'desc', [string, number][]]>([
    // A tie at the n-th place: both are in, the list is longer than n.
    [
      2,
      'desc',
      [
        ['a', 1],
        ['b', 2],
        ['c', 2],
      ],
    ],
    [
      3,
      'desc',
      [
        ['a', 1],
        ['b', 2],
        ['c', 2],
      ],
    ],
    // Competition ranking: 1, 2, 2, 4; the missing value is left out.
    [
      10,
      'desc',
      [
        ['a', 1],
        ['b', 2],
        ['c', 2],
        ['d', 4],
      ],
    ],
    [1, 'asc', [['d', 1]]],
  ])('top or bottom %i (%s)', (n, order, expected) => {
    const ranked = extremes(items, n, order, (x, y) => x.localeCompare(y));
    expect(ranked.map((entry) => [entry.item, entry.rank])).toEqual(expected);
  });
});
