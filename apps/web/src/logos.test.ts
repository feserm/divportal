import { describe, expect, it } from 'vitest';
import { logoSources, type LogoSettings } from './lib/logos.ts';

const file = (hash: string) => `/api/internal/files/${hash}`;

describe('logoSources', () => {
  const cases: [
    string,
    LogoSettings,
    { light: string | null; dark: string | null; custom: boolean },
  ][] = [
    [
      'no upload: no logo at all',
      { light: null, dark: null },
      { light: null, dark: null, custom: false },
    ],
    [
      'a light upload: it is used for both themes',
      { light: 'a'.repeat(64), dark: null },
      { light: file('a'.repeat(64)), dark: file('a'.repeat(64)), custom: true },
    ],
    [
      'both uploaded: each theme its own',
      { light: 'a'.repeat(64), dark: 'b'.repeat(64) },
      { light: file('a'.repeat(64)), dark: file('b'.repeat(64)), custom: true },
    ],
    [
      'a dark upload only: the light theme has no logo',
      { light: null, dark: 'b'.repeat(64) },
      { light: null, dark: file('b'.repeat(64)), custom: true },
    ],
  ];
  it.each(cases)('%s', (_name, logos, expected) => {
    expect(logoSources(logos, file)).toEqual(expected);
  });
});
