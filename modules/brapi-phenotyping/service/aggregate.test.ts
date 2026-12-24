// One value per unit and variable from a time series (DivPortal ADR-0009, section 3), with known answers.
import { describe, expect, it } from 'vitest';
import { aggregate, type Aggregation, type Point } from './aggregate.ts';
import type { DataType } from './values.ts';

const day = (d: number) => Date.UTC(2023, 5, d);
const p = (time: number | null, value: string, id: string): Point => ({
  time,
  value,
  observationDbId: id,
});

// Days 1, 3 and 5; two values at day 5 (the test server's case); one without a timestamp.
const series = [
  p(day(3), '20', 'o3'),
  p(null, '5', 'o0'),
  p(day(1), '10', 'o1'),
  p(day(5), '40', 'o5b'),
  p(day(5), '30', 'o5a'),
];

describe('aggregate', () => {
  it.each<[Aggregation, DataType, number | undefined, string | null, boolean]>([
    ['last', 'Numerical', undefined, '35', true],
    ['first', 'Numerical', undefined, '5', false],
    ['mean', 'Numerical', undefined, '21', false],
    ['max', 'Numerical', undefined, '40', false],
    ['min', 'Numerical', undefined, '5', false],
    // The latest on or before the day: day 3 (its end is exclusive at day 4).
    ['at', 'Numerical', day(4), '20', false],
    // Before every timestamp only the untimed value counts.
    ['at', 'Numerical', day(1), '5', false],
    // Not a number: several at the latest moment take the smallest observationDbId.
    ['last', 'Nominal', undefined, '30', true],
    // `mean` does not fit a nominal variable: `last`.
    ['mean', 'Nominal', undefined, '30', true],
  ])('%s of a %s series is %j', (mode, type, at, value, several) => {
    const cell = aggregate(series, type, mode, at);
    expect(cell?.value).toBe(value);
    expect(cell?.several).toBe(several);
    expect(cell?.points).toBe(5);
  });

  it('gives no cell without observations, or none before the day', () => {
    expect(aggregate([], 'Numerical', 'last')).toBeNull();
    expect(aggregate([p(day(5), '1', 'a')], 'Numerical', 'at', day(2))).toBeNull();
  });

  it('keeps a value that is not a number as written, without a number', () => {
    expect(aggregate([p(day(1), 'NA', 'a')], 'Numerical', 'last')).toEqual({
      value: 'NA',
      number: null,
      points: 1,
      several: false,
    });
    // `mean` over no number shows the latest value as written.
    expect(aggregate([p(day(1), '1,5', 'a')], 'Numerical', 'mean')?.value).toBe('1,5');
    // Numbers among values that are not: the mean of the numbers.
    expect(
      aggregate(
        [p(day(1), '2', 'a'), p(day(2), 'NA', 'b'), p(day(3), '4', 'c')],
        'Numerical',
        'mean',
      )?.number,
    ).toBe(3);
  });
});
