import { describe, expect, it } from 'vitest';
import { backoffSeconds } from './backoff.ts';

describe('backoffSeconds', () => {
  it('never decreases and never exceeds an hour', () => {
    let previous = 0;
    for (let attempt = 1; attempt <= 40; attempt += 1) {
      const wait = backoffSeconds(attempt);
      expect(wait).toBeGreaterThanOrEqual(previous);
      expect(wait).toBeLessThanOrEqual(3600);
      previous = wait;
    }
  });
});
