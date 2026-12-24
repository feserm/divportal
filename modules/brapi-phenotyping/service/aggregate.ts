// One value per unit and variable from a time series (DivPortal ADR-0009, section 3): the cell of the results table.
//
// - `last` (default) and `first`: the value at the latest (earliest) `observationTimeStamp`;
// - `mean`, `max`, `min`: over all values (numerical variables only; other types fall back to `last`);
// - `at`: the latest value on or before a day (UTC).
//
// An observation without a timestamp, or with one that does not parse, counts as earlier than every timestamped one.
// Several values at the same moment: their mean for a numerical variable, else the value of the smallest
// `observationDbId`; the cell says so (`several`).
import { parseNumber, type DataType } from './values.ts';

export const AGGREGATIONS = ['last', 'first', 'mean', 'max', 'min', 'at'] as const;
export type Aggregation = (typeof AGGREGATIONS)[number];

/** One observation of a unit and variable. */
export interface Point {
  /** Milliseconds since 1970, or `null` without a (valid) timestamp. */
  time: number | null;
  value: string;
  observationDbId: string;
}

export interface Cell {
  /** As the server wrote it, or the computed number as text (a mean). */
  value: string;
  /** The number, for a numerical variable whose value parses; else `null`. */
  number: number | null;
  /** How many observations the unit has for this variable. */
  points: number;
  /** Several values at the chosen moment (their mean, or the first by `observationDbId`). */
  several: boolean;
}

/** Whether `mode` works for `type`; `mean`, `max` and `min` need numbers. */
export const fitsType = (mode: Aggregation, type: DataType) =>
  type === 'Numerical' || !['mean', 'max', 'min'].includes(mode);

const byTime = (a: Point, b: Point) => (a.time ?? -Infinity) - (b.time ?? -Infinity);
const byId = (a: Point, b: Point) =>
  a.observationDbId < b.observationDbId ? -1 : a.observationDbId > b.observationDbId ? 1 : 0;

const mean = (numbers: readonly number[]) =>
  numbers.reduce((sum, value) => sum + value, 0) / numbers.length;

/** The one value of a group of observations at the same moment. */
function single(group: readonly Point[], type: DataType, points: number): Cell {
  const several = group.length > 1;
  if (type === 'Numerical' && several) {
    const numbers = group.map((p) => parseNumber(p.value)).filter((n) => n !== undefined);
    if (numbers.length > 0) {
      const value = mean(numbers);
      return { value: String(value), number: value, points, several };
    }
  }
  const chosen = [...group].sort(byId)[0]!;
  const number = type === 'Numerical' ? (parseNumber(chosen.value) ?? null) : null;
  return { value: chosen.value, number, points, several };
}

/**
 * The cell of a unit and variable, or `null` when there is no value (no observation, or none on or before `at`).
 * `at` is the end of the chosen day in milliseconds (exclusive), for `mode` `at` only.
 */
export function aggregate(
  series: readonly Point[],
  type: DataType,
  mode: Aggregation,
  at?: number,
): Cell | null {
  if (series.length === 0) return null;
  const points = series.length;
  const effective = fitsType(mode, type) ? mode : 'last';
  if (effective === 'mean' || effective === 'max' || effective === 'min') {
    const numbers = series.map((p) => parseNumber(p.value)).filter((n) => n !== undefined);
    // No value is a number: the cell shows the latest value as written.
    if (numbers.length === 0) return aggregate(series, type, 'last');
    const value =
      effective === 'mean'
        ? mean(numbers)
        : effective === 'max'
          ? Math.max(...numbers)
          : Math.min(...numbers);
    return { value: String(value), number: value, points, several: false };
  }
  const candidates =
    effective === 'at'
      ? series.filter((p) => at !== undefined && (p.time === null || p.time < at))
      : series;
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort(byTime);
  const moment = effective === 'first' ? sorted[0]!.time : sorted.at(-1)!.time;
  return single(
    sorted.filter((p) => p.time === moment),
    type,
    points,
  );
}
