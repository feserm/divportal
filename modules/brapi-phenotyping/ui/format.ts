// Numbers of the results as a reader sees them: rounded to the scale's decimal places when it has them, else to at
// most three; never more precise than the server's own values suggest.

export function formatNumber(
  value: number | null | undefined,
  locale: string,
  decimalPlaces?: number | null,
): string {
  if (value === null || value === undefined) return '–';
  const digits =
    typeof decimalPlaces === 'number' && decimalPlaces >= 0 && decimalPlaces <= 10
      ? decimalPlaces
      : undefined;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits ?? 3,
  }).format(value);
}
