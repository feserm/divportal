import { describe, expect, it } from 'vitest';
import {
  catalogueProblems,
  createTranslator,
  mergeBundles,
  negotiateLocale,
  parseAcceptLanguage,
} from './i18n.ts';

describe('createTranslator', () => {
  const bundles = {
    en: { 'nav.home': 'Home', 'only.en': 'English only', hi: 'Hi {name}' },
    de: { 'nav.home': 'Start' },
  };
  it('uses the locale, then English, then the key', () => {
    const de = createTranslator(bundles, 'de');
    expect(de('nav.home')).toBe('Start');
    expect(de('only.en')).toBe('English only');
    expect(de('unknown.key')).toBe('unknown.key');
    expect(createTranslator(bundles, 'fr')('nav.home')).toBe('Home');
    expect(createTranslator(bundles, 'en')('hi', { name: 'Ada' })).toBe('Hi Ada');
  });
});

describe('mergeBundles', () => {
  it('merges modules and refuses a key defined twice for one locale', () => {
    expect(mergeBundles([{ en: { a: '1' } }, { en: { b: '2' }, de: { a: 'eins' } }])).toEqual({
      en: { a: '1', b: '2' },
      de: { a: 'eins' },
    });
    expect(() => mergeBundles([{ en: { a: '1' } }, { en: { a: '2' } }])).toThrow(/twice/);
  });
});

describe('plural forms', () => {
  const bundles = {
    en: { 'n.one': '{count} session', 'n.other': '{count} sessions', plain: 'plain' },
    de: { 'n.one': '{count} Sitzung', 'n.other': '{count} Sitzungen' },
  };
  it.each([
    ['en', 1, '1 session'],
    ['en', 2, '2 sessions'],
    ['de', 1, '1 Sitzung'],
  ])('%s with %i gives %j', (locale, count, expected) => {
    expect(createTranslator(bundles, locale)('n', { count })).toBe(expected);
  });
});

describe('parseAcceptLanguage', () => {
  it.each([
    ['de-DE,de;q=0.9,en;q=0.8', ['de-DE', 'de', 'en']],
    ['fr;q=0, de', ['de']],
    [undefined, []],
    ['de;q=abc, en', ['de', 'en']],
  ])('%j → %j', (header, expected) => {
    expect(parseAcceptLanguage(header)).toEqual(expected);
  });
  it('reads no more than the first 1000 characters', () => {
    expect(parseAcceptLanguage(`${'x'.repeat(2000)},de`)).toEqual([]);
  });
});

describe('negotiateLocale (ADR-0022: the person, the browser, the instance, English)', () => {
  it.each([
    [{ preferred: 'de', acceptLanguage: 'en' }, 'de'],
    [{ acceptLanguage: 'fr, de;q=0.8' }, 'de'],
    [{ acceptLanguage: 'fr', instanceDefault: 'de' }, 'de'],
    [{ preferred: 'xx', acceptLanguage: 'fr', instanceDefault: 'yy' }, 'en'],
  ])('%j → %s', (input, expected) => {
    expect(negotiateLocale(input)).toBe(expected);
  });
});

describe('catalogueProblems', () => {
  it('names a key German lacks, an extra one, a changed placeholder and a plural without other', () => {
    const problems = catalogueProblems({
      en: { a: 'A', b: 'B {x}', c: 'C' },
      de: { a: 'A', b: 'B {y}', extra: 'E', 'n.one': 'eins' },
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        'de: missing "c"',
        'de: "b" has other placeholders than the English text',
        'de: "extra" has no English text',
        'de: "n.one" has no English text',
        'de: "n" has plural forms but no "other"',
      ]),
    );
  });
});
