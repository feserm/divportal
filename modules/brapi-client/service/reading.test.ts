// One object by its DbId (DivPortal ADR-0005, section 4): the single-item call or the filtered list.
import { describe, expect, it } from 'vitest';
import { BrapiError } from './errors.ts';
import { readOne } from './reading.ts';

const STUDY = {
  one: { service: 'studies/{studyDbId}', method: 'GET' },
  list: { service: 'studies', method: 'GET' },
  key: 'studyDbId',
} as const;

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
    expect(await readOne(c as never, STUDY, 's1')).toEqual({ studyDbId: 's1' });
    expect(await readOne(c as never, STUDY, 'nope')).toBeUndefined();
    expect(c.asked).toEqual(['GET studies/{studyDbId}', 'GET studies/{studyDbId}']);
  });

  it('falls back to the list filtered by the DbId, and refuses two answers for one DbId', async () => {
    const c = client(['GET studies'], [{ studyDbId: 's1' }]);
    expect(await readOne(c as never, STUDY, 's1')).toEqual({ studyDbId: 's1' });
    expect(c.asked).toEqual(['GET studies?studyDbId=s1']);
    // A server that ignores the filter answers with more than the one study.
    const ignoring = client(['GET studies'], [{ studyDbId: 's1' }, { studyDbId: '*' }]);
    await expect(readOne(ignoring as never, STUDY, 's1')).rejects.toMatchObject({
      kind: 'invalid-response',
    });
  });
});
