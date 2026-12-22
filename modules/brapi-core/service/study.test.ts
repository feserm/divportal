// The study page's choices (DivPortal ADR-0005, section 4): the single-item call or the filtered list, the units per
// level with known answers, and which values from the server may become links.
import { BrapiError } from '@divportal/brapi-client/public';
import { describe, expect, it } from 'vitest';
import { contactOf, countLevels, ENTITIES, readOne, safeUrl } from './study.ts';

/** A client that offers the given calls and answers from `studies`. */
function client(offered: string[], studies: { studyDbId: string }[]) {
  const asked: string[] = [];
  const key = (call: { service: string; method: string }) => `${call.method} ${call.service}`;
  return {
    asked,
    may: (call: { service: string; method: string }) =>
      Promise.resolve(offered.includes(key(call))),
    get: (
      call: { service: string; method: string },
      options: { path?: Record<string, string> },
    ) => {
      asked.push(key(call));
      const found = studies.find((s) => s.studyDbId === options.path?.studyDbId);
      if (!found) return Promise.reject(new BrapiError('http', { status: 404 }));
      return Promise.resolve({ result: found });
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- the client's `list` is an async iterator
    list: async function* (
      call: { service: string; method: string },
      options: { query?: Record<string, string> },
    ) {
      asked.push(`${key(call)}?studyDbId=${options.query?.studyDbId}`);
      for (const study of studies)
        if (study.studyDbId === options.query?.studyDbId || study.studyDbId === '*') yield study;
    },
  };
}

describe('readOne', () => {
  it('uses the single-item call when offered, and reads its 404 as "none"', async () => {
    const c = client(['GET studies/{studyDbId}', 'GET studies'], [{ studyDbId: 's1' }]);
    expect(await readOne(c as never, ENTITIES.study, 's1')).toEqual({ studyDbId: 's1' });
    expect(await readOne(c as never, ENTITIES.study, 'nope')).toBeUndefined();
    expect(c.asked).toEqual(['GET studies/{studyDbId}', 'GET studies/{studyDbId}']);
  });

  it('falls back to the list filtered by the DbId, and refuses two answers for one DbId', async () => {
    const c = client(['GET studies'], [{ studyDbId: 's1' }]);
    expect(await readOne(c as never, ENTITIES.study, 's1')).toEqual({ studyDbId: 's1' });
    expect(c.asked).toEqual(['GET studies?studyDbId=s1']);
    // A server that ignores the filter answers with more than the one study.
    const ignoring = client(['GET studies'], [{ studyDbId: 's1' }, { studyDbId: '*' }]);
    await expect(readOne(ignoring as never, ENTITIES.study, 's1')).rejects.toMatchObject({
      kind: 'invalid-response',
    });
  });
});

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
