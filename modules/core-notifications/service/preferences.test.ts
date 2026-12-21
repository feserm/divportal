// The preference rule, pure: which channels a person wants for a template.
import { describe, expect, it } from 'vitest';
import { resolveChannels } from './preferences.ts';

const normal = { category: 'account', mandatory: false };
const mandatory = { category: 'security', mandatory: true };

describe('resolveChannels', () => {
  const cases: [string, { category: string; mandatory: boolean }, unknown, boolean, boolean][] = [
    ['nothing stored: both on', normal, undefined, true, true],
    ['email off', normal, { account: { email: false } }, false, true],
    ['both off', normal, { account: { email: false, inApp: false } }, false, false],
    ['another category off: no effect', normal, { reminders: { email: false } }, true, true],
    [
      'a stored value of the wrong shape: treated as not set',
      normal,
      { account: 'off' },
      true,
      true,
    ],
    [
      'a mandatory template ignores both off',
      mandatory,
      { security: { email: false, inApp: false } },
      true,
      true,
    ],
  ];
  it.each(cases)('%s', (_name, template, stored, email, inApp) => {
    expect(resolveChannels(template, stored)).toEqual({ email, inApp });
  });
});
