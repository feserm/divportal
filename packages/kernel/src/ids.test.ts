import { describe, expect, it } from 'vitest';
import { ids } from './ids.ts';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('ids.uuidv7', () => {
  it('has the version and variant bits of a UUIDv7', () => {
    for (let i = 0; i < 200; i++) expect(ids.uuidv7()).toMatch(UUID_V7);
  });

  it('sorts in creation order, also within one millisecond', () => {
    const created = Array.from({ length: 20_000 }, () => ids.uuidv7());
    expect([...created].sort()).toEqual(created);
  });
});
