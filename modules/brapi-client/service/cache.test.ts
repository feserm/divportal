// Cache key normalisation (DivPortal ADR-0004, section 7): requests that ask the same get the same key, and anything
// that changes the answer changes it.
import { describe, expect, it } from 'vitest';
import { cacheKey, canonicalJson, entityOf, normaliseQuery } from './cache.ts';

const base = {
  baseUrl: 'https://brapi.example.org/brapi/v2',
  method: 'GET',
  path: 'studies',
  query: normaliseQuery({ page: 0, pageSize: 100, trialDbId: 't1' }),
};

describe('cache keys', () => {
  it('are equal for the same request written differently', () => {
    expect(
      cacheKey({
        ...base,
        baseUrl: 'https://brapi.example.org/brapi/v2/',
        method: 'get',
        path: '/studies/',
        query: normaliseQuery({ trialDbId: 't1', pageSize: 100, page: 0, empty: '', gone: null }),
      }),
    ).toBe(cacheKey(base));
    expect(canonicalJson({ b: [1], a: { y: 1, x: null }, empty: [], none: null, page: 0 })).toBe(
      canonicalJson({ page: 0, a: { y: 1 }, b: [1] }),
    );
  });

  it('differ for another server, method, path, query value, page or body', () => {
    const key = cacheKey(base);
    expect(cacheKey({ ...base, baseUrl: 'https://other.example.org/brapi/v2' })).not.toBe(key);
    expect(cacheKey({ ...base, path: 'trials' })).not.toBe(key);
    expect(
      cacheKey({ ...base, query: normaliseQuery({ page: 1, pageSize: 100, trialDbId: 't1' }) }),
    ).not.toBe(key);
    const search = { ...base, method: 'POST', path: 'search/studies', query: [] };
    expect(cacheKey({ ...search, body: canonicalJson({ studyDbIds: ['a'] }) })).not.toBe(
      cacheKey({ ...search, body: canonicalJson({ studyDbIds: ['b'] }) }),
    );
  });

  it('name the entity that chooses the lifetime', () => {
    expect(entityOf('studies/{studyDbId}')).toBe('studies');
    expect(entityOf('search/germplasm')).toBe('germplasm');
    expect(entityOf('germplasm/{germplasmDbId}/mcpd')).toBe('germplasm');
  });
});
