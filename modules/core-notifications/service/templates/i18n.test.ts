import { describe, expect, it } from 'vitest';
import { createTranslator } from './i18n.ts';

const catalogues = {
  en: { hello: 'Hello {name}', onlyEnglish: 'Only in English', twice: '{a} and {a}' },
  de: { hello: 'Hallo {name}', twice: '{a} und {a}' },
};

describe('createTranslator', () => {
  it('falls back to English for a key the language lacks, and reports it', () => {
    const missing: string[] = [];
    const t = createTranslator(catalogues, 'de', { onFallback: (key) => missing.push(key) });
    expect(t('onlyEnglish')).toBe('Only in English');
    expect(missing).toEqual(['onlyEnglish']);
  });

  it('cleans a value to one line, so a name cannot break a subject or add a mark', () => {
    const t = createTranslator(catalogues, 'en');
    expect(t('hello', { name: 'Eve\r\nBcc: x@example.org\u202E' })).toBe(
      'Hello Eve Bcc: x@example.org',
    );
  });
});
