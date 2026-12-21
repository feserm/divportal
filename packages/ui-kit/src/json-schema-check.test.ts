import { describe, expect, it } from 'vitest';
import { checkJsonSchema, type JsonSchema } from './json-schema-check.ts';

const object: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 5, pattern: '^[a-z]+$' },
    links: { type: 'array', maxItems: 2, uniqueItems: true, items: { type: 'string' } },
    stage: { type: 'string', enum: ['DEV', 'PROD'], widget: 'select', default: 'DEV' },
    contact: {
      type: 'object',
      additionalProperties: false,
      properties: { email: { type: 'string' }, type: { type: 'string' } },
      dependentRequired: { email: ['type'], type: ['email'] },
    },
  },
};

const verdict = (schema: JsonSchema, value: unknown) =>
  checkJsonSchema(schema, value).map((issue) => `${issue.pointer || '/'} ${issue.keyword}`);

describe('checkJsonSchema', () => {
  it.each<[string, unknown, string[]]>([
    ['a good value', { name: 'abc' }, []],
    ['a missing required property', {}, ['/name required']],
    ['too short', { name: '' }, ['/name minLength', '/name pattern']],
    ['an unknown property', { name: 'abc', extra: 1 }, ['/extra additionalProperties']],
    ['a value outside the enum', { name: 'abc', stage: 'XX' }, ['/stage enum']],
    [
      'one part of a pair',
      { name: 'abc', contact: { email: 'a' } },
      ['/contact/type dependentRequired'],
    ],
  ])('%s', (_label, value, expected) => {
    expect(verdict(object, value)).toEqual(expected);
  });

  it('counts a number as an integer or a number, and checks its bounds', () => {
    const schema = { type: 'integer', minimum: 1, maximum: 3 };
    expect(verdict(schema, 2)).toEqual([]);
    expect(verdict(schema, 2.5)).toEqual(['/ type']);
    expect(verdict(schema, 0)).toEqual(['/ minimum']);
    expect(verdict(schema, 4)).toEqual(['/ maximum']);
    expect(verdict({ type: 'number' }, 1)).toEqual([]);
  });

  it('accepts a value that one branch of anyOf accepts (a nullable string), and says anyOf when none does', () => {
    const nullable = { anyOf: [{ type: 'string', maxLength: 3 }, { type: 'null' }] };
    expect(verdict(nullable, 'abc')).toEqual([]);
    expect(verdict(nullable, null)).toEqual([]);
    expect(verdict(nullable, 'abcd')).toEqual(['/ anyOf']);
    expect(verdict(nullable, 4)).toEqual(['/ anyOf']);
    expect(
      verdict({ type: 'object', properties: { service: nullable } }, { service: 'toolong' }),
    ).toEqual(['/service anyOf']);
  });

  it('reads a pattern as a Unicode regular expression, unanchored unless it says so', () => {
    expect(verdict({ type: 'string', pattern: 'b' }, 'abc')).toEqual([]);
    expect(verdict({ type: 'string', pattern: '^b$' }, 'abc')).toEqual(['/ pattern']);
  });
});
