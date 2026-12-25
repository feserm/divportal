// Summary statistics, histograms, box plots and the extreme accessions of a numerical variable (DivPortal ADR-0009,
// section 4). Pure functions with table-driven tests and known answers; no statistics library.

export interface Summary {
  /** Cells with a number. */
  n: number;
  /** Units without a cell. */
  missing: number;
  /** Cells that do not parse as a number. */
  notNumeric: number;
  mean: number | null;
  /** The sample standard deviation (n − 1); `null` for n < 2. */
  sd: number | null;
  min: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  max: number | null;
}

const ascending = (values: readonly number[]) => [...values].sort((a, b) => a - b);

/**
 * The `p`-quantile of sorted values, Hyndman and Fan's type 7 (R's default, NumPy's `linear`, spreadsheets'
 * `QUARTILE.INC`): linear interpolation at h = (n − 1)·p. `null` without values.
 */
export function quantile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const h = (sorted.length - 1) * p;
  const low = Math.floor(h);
  const high = Math.ceil(h);
  return sorted[low]! + (h - low) * (sorted[high]! - sorted[low]!);
}

/** The summary of the numbers of a set of units; `missing` and `notNumeric` are counted by the caller's units. */
export function summarise(
  numbers: readonly number[],
  counts: { missing: number; notNumeric: number } = { missing: 0, notNumeric: 0 },
): Summary {
  const sorted = ascending(numbers);
  const n = sorted.length;
  const mean = n === 0 ? null : sorted.reduce((sum, value) => sum + value, 0) / n;
  const sd =
    n < 2 || mean === null
      ? null
      : Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1));
  return {
    n,
    ...counts,
    mean,
    sd,
    min: sorted[0] ?? null,
    q1: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    q3: quantile(sorted, 0.75),
    max: sorted.at(-1) ?? null,
  };
}

export interface Bin {
  /** Left edge, included. */
  from: number;
  /** Right edge, excluded except for the last bin. */
  to: number;
  count: number;
}

/** The most bins of a histogram. */
export const MAX_BINS = 30;

/**
 * A histogram by Sturges' rule: k = ⌈log₂ n⌉ + 1 equal bins over [min, max], at most 30, left-closed with the last
 * one closed on both ends. All values equal: one bin. Integers with max − min + 1 ≤ k: one bin per integer, so a
 * count is not split into fractions.
 */
export function histogram(numbers: readonly number[]): Bin[] {
  if (numbers.length === 0) return [];
  const sorted = ascending(numbers);
  const min = sorted[0]!;
  const max = sorted.at(-1)!;
  if (min === max) return [{ from: min, to: max, count: sorted.length }];
  const k = Math.min(MAX_BINS, Math.ceil(Math.log2(sorted.length)) + 1);
  if (sorted.every(Number.isInteger) && max - min + 1 <= k) {
    const bins = Array.from({ length: max - min + 1 }, (_, i) => ({
      from: min + i,
      to: min + i + 1,
      count: 0,
    }));
    for (const value of sorted) bins[value - min]!.count += 1;
    return bins;
  }
  const width = (max - min) / k;
  const bins = Array.from({ length: k }, (_, i) => ({
    from: min + i * width,
    to: i === k - 1 ? max : min + (i + 1) * width,
    count: 0,
  }));
  for (const value of sorted) bins[binOf(value, min, width, k)]!.count += 1;
  return bins;
}

/** The bin of a value in a histogram of `k` equal bins from `min` (the last bin takes `max`). */
export function binOf(value: number, min: number, width: number, k: number): number {
  return width === 0 ? 0 : Math.min(k - 1, Math.max(0, Math.floor((value - min) / width)));
}

export interface Box<Label = string> {
  n: number;
  low: number;
  q1: number;
  median: number;
  q3: number;
  high: number;
  outliers: { value: number; label: Label }[];
}

/**
 * A box of a box plot with Tukey's whiskers: to the most extreme value within 1.5 × IQR of the box; the values
 * beyond are outliers, in ascending order. `null` without values.
 */
export function box<Label>(points: readonly { value: number; label: Label }[]): Box<Label> | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => a.value - b.value);
  const values = sorted.map((point) => point.value);
  const q1 = quantile(values, 0.25)!;
  const q3 = quantile(values, 0.75)!;
  const fence = 1.5 * (q3 - q1);
  const inside = values.filter((value) => value >= q1 - fence && value <= q3 + fence);
  return {
    n: values.length,
    low: inside[0]!,
    q1,
    median: quantile(values, 0.5)!,
    q3,
    high: inside.at(-1)!,
    outliers: sorted.filter((point) => point.value < q1 - fence || point.value > q3 + fence),
  };
}

export interface Ranked<Item> {
  item: Item;
  value: number;
  /** Standard competition ranking: 1, 2, 2, 4. */
  rank: number;
}

/**
 * The top `n` items by value (`order` `desc`) or the bottom `n` (`asc`), with every item tied with the n-th
 * included, so the list may be longer than `n`. Items without a value are left out; the caller counts them.
 */
export function extremes<Item>(
  items: readonly { item: Item; value: number | null }[],
  n: number,
  order: 'asc' | 'desc',
  tieBreak: (a: Item, b: Item) => number = () => 0,
): Ranked<Item>[] {
  const sign = order === 'desc' ? -1 : 1;
  const sorted = items
    .filter((entry): entry is { item: Item; value: number } => entry.value !== null)
    .sort((a, b) => sign * (a.value - b.value) || tieBreak(a.item, b.item));
  const ranked: Ranked<Item>[] = [];
  sorted.forEach((entry, index) => {
    const previous = ranked[index - 1];
    const rank = previous && previous.value === entry.value ? previous.rank : index + 1;
    ranked.push({ ...entry, rank });
  });
  if (ranked.length <= n) return ranked;
  const cut = ranked[n - 1]!.value;
  return ranked.filter((entry, index) => index < n || entry.value === cut);
}
