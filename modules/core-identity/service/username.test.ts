import { describe, expect, it } from 'vitest';
import { username } from '../validation.ts';
import { usernameBase, usernameCandidates } from './username.ts';

describe('usernameBase', () => {
  it.each([
    [
      'the preferred username first',
      { preferredUsername: 'Mary.Jones', email: 'x@y.org' },
      'mary-jones',
    ],
    [
      'the address when the username cleans to nothing',
      { preferredUsername: '日本', email: 'kim@x.org' },
      'kim',
    ],
    ['a fallback when there is nothing', {}, 'user'],
  ])('uses %s', (_name, claims, expected) => {
    expect(usernameBase(claims)).toBe(expected);
  });

  it('always yields a name the rules accept', () => {
    for (const raw of ['a', 'ab', '--', 'x'.repeat(500), 'Ünï-cödé', '__a__', '9']) {
      expect(username.safeParse(usernameBase({ preferredUsername: raw })).success).toBe(true);
    }
  });
});

describe('usernameCandidates', () => {
  it('is stable for one identity and differs between identities and providers', () => {
    expect(usernameCandidates('a-b', 'p', 's')).toEqual(usernameCandidates('a-b', 'p', 's'));
    expect(usernameCandidates('a-b', 'p', 's')[1]).not.toBe(usernameCandidates('a-b', 'p', 't')[1]);
    expect(usernameCandidates('a-b', 'p', 's')[1]).not.toBe(usernameCandidates('a-b', 'q', 's')[1]);
  });

  it('keeps every candidate inside the length rule, even for the longest base', () => {
    for (const name of usernameCandidates('x'.repeat(31), 'p', 's')) {
      expect(username.safeParse(name).success).toBe(true);
    }
  });
});
