// The study page's choices (DivPortal ADR-0005, section 4): the units per level with known answers, and which values
// from the server may become links. `readOne` is tested in brapi.client, where it lives.
import { describe, expect, it } from 'vitest';
import { contactOf, countLevels, safeUrl } from './study.ts';

describe('countLevels', () => {
  const unit = (level?: string) =>
    level === undefined
      ? { observationUnitPosition: {} }
      : { observationUnitPosition: { observationLevel: { levelName: level } } };

  it.each<[string, unknown[], { level: string | null; count: number }[]]>([
    ['no units', [], []],
    [
      'most first, then by name, units without a level last',
      [unit('plot'), unit('plant'), unit(), unit('plant'), unit('block'), unit('plot'), {}],
      [
        { level: 'plant', count: 2 },
        { level: 'plot', count: 2 },
        { level: 'block', count: 1 },
        { level: null, count: 2 },
      ],
    ],
    // The name as the server writes it: `Plant` and `plant` are two levels (MIRA 0.6.0 has both).
    [
      'names as written',
      [unit('Plant'), unit('plant'), unit('Plant')],
      [
        { level: 'Plant', count: 2 },
        { level: 'plant', count: 1 },
      ],
    ],
  ])('counts %s', (_name, units, expected) => {
    expect(countLevels(units)).toEqual(expected);
  });
});

describe('links from server values', () => {
  it.each<[string, string | null]>([
    ['https://example.org/study?id=1', 'https://example.org/study?id=1'],
    ['http://example.org', 'http://example.org/'],
    ['javascript:alert(1)', null],
    ['data:text/html,<script>', null],
    ['not a url', null],
  ])('safeUrl(%j)', (value, expected) => {
    expect(safeUrl(value)).toBe(expected);
  });

  it('links a contact only where the value has the right form, and keeps the rest as text', () => {
    expect(
      contactOf({ name: 'Bo', email: 'not an address', orcid: '0000-0002-1825-0097' }),
    ).toMatchObject({
      email: 'not an address',
      emailLink: null,
      orcidLink: 'https://orcid.org/0000-0002-1825-0097',
    });
    expect(contactOf({ email: 'ada@example.org', orcid: 'javascript:alert(1)' })).toMatchObject({
      emailLink: 'mailto:ada@example.org',
      orcidLink: null,
    });
  });
});
