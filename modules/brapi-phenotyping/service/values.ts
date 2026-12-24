// Values of observations by the data type of their scale (DivPortal ADR-0009, section 3). BrAPI sends every value as
// a string; how it is read, sorted and summarised depends on `scale.dataType`. Nothing here guesses a locale: `1,5` is
// not a number, and a value that does not parse is shown as written and left out of statistics.

/** The seven data types of BrAPI 2.1 (`TraitDataType`). */
export const DATA_TYPES = [
  'Numerical',
  'Ordinal',
  'Nominal',
  'Code',
  'Date',
  'Duration',
  'Text',
] as const;
export type DataType = (typeof DATA_TYPES)[number];

/** The data type of a scale; a missing or unknown one is `Text`. */
export function dataTypeOf(raw: unknown): DataType {
  return DATA_TYPES.find((type) => type === raw) ?? 'Text';
}

/** Whether values of this type are categories of the scale. */
export const isCategorical = (type: DataType) =>
  type === 'Ordinal' || type === 'Nominal' || type === 'Code';

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** A decimal number with `.` as the decimal mark and an optional exponent; anything else is `undefined`. */
export function parseNumber(value: string | null | undefined): number | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!NUMBER.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})/;
const TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** An ISO 8601 date or date and time as milliseconds since 1970 (UTC; a time without a zone is read as UTC). */
export function parseTimestamp(value: string | null | undefined): number | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!TIMESTAMP.test(trimmed)) return undefined;
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed.slice(10))
    ? trimmed
    : `${trimmed.replace(' ', 'T')}${trimmed.length === 10 ? 'T00:00:00' : ''}Z`;
  const parsed = Date.parse(iso);
  const date = DATE.exec(trimmed);
  // `Date.parse` rolls 2023-02-30 over to March; such a date is not a date.
  if (!Number.isFinite(parsed) || !date) return undefined;
  const day = new Date(Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3])));
  if (day.getUTCMonth() !== Number(date[2]) - 1) return undefined;
  return parsed;
}

/** The UTC day of a timestamp, `YYYY-MM-DD`. */
export const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

export interface Category {
  value: string;
  label: string | null;
}

/**
 * The value a cell sorts by: a number for numerical values, the place in the scale for ordinal ones (values outside
 * the scale after all of it, by text), the time for dates, else the text. `null` when there is nothing to sort by.
 */
export function sortValueOf(
  type: DataType,
  value: string | null,
  number: number | null,
  categories: readonly Category[],
): string | number | null {
  if (value === null) return null;
  if (type === 'Numerical') return number;
  if (type === 'Ordinal') {
    const index = categories.findIndex((category) => category.value === value);
    return index >= 0 ? index : null;
  }
  if (type === 'Date') return parseTimestamp(value) ?? null;
  return value;
}
