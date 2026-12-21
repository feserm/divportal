// The module's own template (the test mail) keeps to the rules of every template.
import { templateProblems } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { BRANDING } from '../test/template-fixtures.ts';
import { testMail } from './system.ts';

describe('the test mail', () => {
  it('keeps to the rules of every template (both languages, escaping)', () => {
    expect(templateProblems(testMail as never, () => ({}), BRANDING)).toEqual([]);
  });
});
