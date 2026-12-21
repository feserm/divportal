import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { useKernels } from '../test/helpers.ts';
import { createRateLimiter } from './rate-limit.ts';

const kernels = useKernels();

async function limiter(options?: Parameters<typeof createRateLimiter>[1]) {
  const kernel = await kernels.inline([]);
  await kernel.migrate();
  return { kernel, limiter: createRateLimiter(kernel.db, { pruneProbability: 0, ...options }) };
}

const SLOW = { capacity: 3, refillPerSecond: 0.001 };

describe('the rate limiter store', () => {
  it('lets a burst of `capacity` through, then denies with a Retry-After', async () => {
    const { limiter: rate } = await limiter();
    const decisions = [];
    for (let i = 0; i < 4; i++) decisions.push(await rate.consume('k', SLOW));
    expect(decisions.map((d) => d.allowed)).toEqual([true, true, true, false]);
    expect(decisions.map((d) => d.remaining)).toEqual([2, 1, 0, 0]);
    expect(decisions[3]!.retryAfterSeconds).toBe(1000); // 1 token at 0.001 per second
    expect(decisions[0]!.retryAfterSeconds).toBe(0);
  });

  it('keeps a bucket per key', async () => {
    const { limiter: rate } = await limiter();
    const one = { capacity: 1, refillPerSecond: 0.001 };
    expect((await rate.consume('a', one)).allowed).toBe(true);
    expect((await rate.consume('a', one)).allowed).toBe(false);
    expect((await rate.consume('b', one)).allowed).toBe(true);
  });

  it('refills with time and never above capacity', async () => {
    const { kernel, limiter: rate } = await limiter();
    const limit = { capacity: 2, refillPerSecond: 1 };
    await rate.consume('k', limit);
    await rate.consume('k', limit);
    expect((await rate.consume('k', limit)).allowed).toBe(false);
    await kernel.db.execute(
      sql`update kernel_rate_bucket set updated_at = now() - interval '1 hour' where key = 'k'`,
    );
    const afterAnHour = await rate.consume('k', limit);
    expect(afterAnHour).toMatchObject({ allowed: true, remaining: 1 }); // 2 (capped), minus 1
  });

  it('gives the last token to one of two parallel requests, never to both', async () => {
    const { limiter: rate } = await limiter();
    const one = { capacity: 1, refillPerSecond: 0.001 };
    for (let round = 0; round < 20; round++) {
      const key = `race-${round}`;
      const results = await Promise.all([rate.consume(key, one), rate.consume(key, one)]);
      expect(results.filter((r) => r.allowed)).toHaveLength(1);
    }
  });
});
