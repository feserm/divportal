// Values by data type (DivPortal ADR-0009, section 3), with known answers.
import { describe, expect, it } from 'vitest';
import { dataTypeOf, parseNumber, parseTimestamp, sortValueOf } from './values.ts';

describe('parseNumber', () => {
  it.each([
    ['12', 12],
    [' 4.00 ', 4],
    ['-0.5', -0.5],
    ['.5', 0.5],
    ['1e3', 1000],
    ['2.5E-1', 0.25],
    ['1,5', undefined],
    ['NA', undefined],
    ['', undefined],
    ['12 cm', undefined],
    ['Infinity', undefined],
    ['0x10', undefined],
    [null, undefined],
  ])('%j is %j', (value, expected) => {
    expect(parseNumber(value)).toBe(expected);
  });
});

describe('parseTimestamp', () => {
  it.each([
    ['2023-06-01', Date.UTC(2023, 5, 1)],
    ['2023-06-01T10:30:00Z', Date.UTC(2023, 5, 1, 10, 30)],
    ['2023-06-01T10:30:00', Date.UTC(2023, 5, 1, 10, 30)],
    ['2023-06-01T12:30:00+02:00', Date.UTC(2023, 5, 1, 10, 30)],
    ['2020-01-14T00:00:00.000Z', Date.UTC(2020, 0, 14)],
    ['2023-02-30', undefined],
    ['June 2023', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('%j is %j', (value, expected) => {
    expect(parseTimestamp(value)).toBe(expected);
  });
});

describe('dataTypeOf and sortValueOf', () => {
  const scale = [
    { value: '1', label: 'very low' },
    { value: '3', label: null },
    { value: '5', label: 'very high' },
  ];

  it('reads an unknown or missing type as Text', () => {
    expect(dataTypeOf('Numerical')).toBe('Numerical');
    expect(dataTypeOf('numeric')).toBe('Text');
    expect(dataTypeOf(undefined)).toBe('Text');
  });

  it.each([
    ['Numerical', '4.00', 4, 4],
    ['Numerical', 'NA', null, null],
    ['Ordinal', '5', null, 2],
    ['Ordinal', '9', null, null],
    ['Date', '2023-06-01', null, Date.UTC(2023, 5, 1)],
    ['Nominal', 'W', null, 'W'],
  ] as const)('%s %j sorts by %j', (type, value, number, expected) => {
    expect(sortValueOf(type, value, number, scale)).toBe(expected);
  });
});
