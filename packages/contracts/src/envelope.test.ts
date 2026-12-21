import { describe, expect, it } from 'vitest';
import { listEnvelope, paginate, paginationQuery } from './envelope.ts';
import { z } from './route.ts';

describe('paginationQuery', () => {
  const query = paginationQuery();

  const valid: [string, Record<string, string>, { page: number; pageSize: number }][] = [
    ['no parameters use the defaults', {}, { page: 0, pageSize: 20 }],
    ['an explicit page and size', { page: '3', pageSize: '50' }, { page: 3, pageSize: 50 }],
    ['the largest page size', { pageSize: '100' }, { page: 0, pageSize: 100 }],
  ];
  it.each(valid)('%s', (_name, input, expected) => {
    expect(query.parse(input)).toEqual(expected);
  });

  const invalid: [string, Record<string, string>, string][] = [
    ['a negative page', { page: '-1' }, 'page'],
    ['a text page', { page: 'abc' }, 'page'],
    ['an exponent', { page: '1e3' }, 'page'],
    ['a page beyond the limit', { page: '1000001' }, 'page'],
    ['size 0', { pageSize: '0' }, 'pageSize'],
    ['a size above the limit', { pageSize: '101' }, 'pageSize'],
    ['an unknown parameter', { limit: '5' }, ''],
  ];
  it.each(invalid)('rejects %s', (_name, input, field) => {
    const result = query.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success && field)
      expect(result.error.issues.some((issue) => issue.path[0] === field)).toBe(true);
  });

  it('can be extended with more filters, which stay strict', () => {
    const extended = query.extend({ q: z.string().max(5).optional() });
    expect(extended.parse({ q: 'abc', page: '1' })).toEqual({ q: 'abc', page: 1, pageSize: 20 });
    expect(extended.safeParse({ q: 'abcdef' }).success).toBe(false);
    expect(extended.safeParse({ other: 'x' }).success).toBe(false);
  });
});

describe('paginate', () => {
  const rows = ['a', 'b'];
  const cases: [string, { page: number; pageSize: number }, number, unknown][] = [
    [
      'an empty set has no pages',
      { page: 0, pageSize: 20 },
      0,
      { currentPage: 0, pageSize: 20, totalCount: 0, totalPages: 0 },
    ],
    [
      'one more than a page',
      { page: 0, pageSize: 20 },
      21,
      { currentPage: 0, pageSize: 20, totalCount: 21, totalPages: 2 },
    ],
    [
      'a page past the end still reports the totals',
      { page: 9, pageSize: 10 },
      45,
      { currentPage: 9, pageSize: 10, totalCount: 45, totalPages: 5 },
    ],
  ];
  it.each(cases)('%s', (_name, query, total, metadata) => {
    expect(paginate(query, total, rows)).toEqual({ metadata, result: rows });
  });

  it('the metadata satisfies the envelope schema', () => {
    const schema = listEnvelope(z.string());
    expect(schema.safeParse(paginate({ page: 1, pageSize: 5 }, 12, rows)).success).toBe(true);
    expect(schema.safeParse({ metadata: {}, result: [] }).success).toBe(false);
  });
});
