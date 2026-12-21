import { ApiError } from '@divportal/contracts/client';
import { describe, expect, it } from 'vitest';
import { failureOf, firstError } from './forms.ts';

const problem = (status: number, extra: object = {}) => ({
  type: 'about:blank',
  title: 't',
  status,
  ...extra,
});

describe('failureOf', () => {
  it('groups the messages of a 422 by field, whether the path says body or not', () => {
    const failure = failureOf(
      new ApiError(
        422,
        problem(422, {
          detail: 'The request is not valid.',
          errors: [
            { in: 'body', path: 'body.password', message: 'is in a breach' },
            { in: 'body', path: 'password', message: 'is too short' },
            { in: 'body', path: 'items.0.name', message: 'is empty' },
            { path: '', message: 'something general' },
          ],
        }),
      ),
    );
    expect(failure.fields).toEqual({
      password: ['is in a breach', 'is too short'],
      'items.0.name': ['is empty'],
    });
    expect(failure.general).toEqual(['something general']);
    expect(firstError(failure, 'password')).toBe('is in a breach');
    expect(firstError(failure, 'nope')).toBeUndefined();
    expect(firstError(undefined, 'password')).toBeUndefined();
  });
});
