// The visit cache behind `remember`: one answer per visitor and key for a few minutes, never shared between visitors, never kept
// when the load fails, bounded in size.
import { describe, expect, it } from 'vitest';
import { createVisitCache } from './visit-cache.ts';

function counter() {
  let calls = 0;
  return { load: () => Promise.resolve(++calls), calls: () => calls };
}

describe('the visit cache', () => {
  it('keeps visitors and keys apart', async () => {
    const cache = createVisitCache();
    const c = counter();
    expect(await cache.forVisitor('cookie-a')('k', c.load)).toBe(1);
    expect(await cache.forVisitor('cookie-b')('k', c.load)).toBe(2);
    expect(await cache.forVisitor('cookie-a')('other', c.load)).toBe(3);
    expect(await cache.forVisitor('cookie-a')('k', c.load)).toBe(1);
  });

  it('keeps nothing for a request without a cookie', async () => {
    const cache = createVisitCache();
    const c = counter();
    await cache.forVisitor(undefined)('k', c.load);
    await cache.forVisitor(undefined)('k', c.load);
    expect(c.calls()).toBe(2);
    expect(cache.size).toBe(0);
  });
});
