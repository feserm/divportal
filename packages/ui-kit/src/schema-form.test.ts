import { z } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import {
  describeField,
  describeRoot,
  emptyValue,
  errorsByPointer,
  omitDefaults,
  prune,
  resolve,
  variantSeed,
  type JsonSchema,
} from './schema-form.ts';

const json = (schema: z.ZodType): JsonSchema =>
  z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });

describe('errorsByPointer', () => {
  it('groups the messages by field and joins two on one field', () => {
    const errors = errorsByPointer(
      { 'values.a.b': ['one'], 'a.b': ['two'], 'values.c.0': ['three'], values: ['whole'] },
      'values',
    );
    expect(Object.fromEntries(errors)).toEqual({
      '/a/b': ['one', 'two'],
      '/c/0': ['three'],
      '': ['whole'],
    });
  });
});

describe('describeRoot', () => {
  const schema = json(
    z.strictObject({
      localAccounts: z.boolean().default(true).meta({ title: 'Local accounts', group: 'Access' }),
      name: z.string().min(1).max(40).meta({ description: 'The name', order: 2 }),
      note: z.string().max(2000).optional(),
      port: z.number().int().min(1).max(65535).default(25),
      ratio: z.number().min(0).max(1).optional(),
      mode: z.enum(['a', 'b']).default('a'),
      secret: z.string().meta({ writeOnly: true }).optional(),
      logo: z.string().optional().meta({ widget: 'logo', 'x-group': 'Look' }),
      tags: z.array(z.string()).max(5).default([]),
      limits: z
        .strictObject({ burst: z.int().min(1), perMinute: z.number() })
        .default({ burst: 1, perMinute: 1 }),
      providers: z
        .array(z.strictObject({ id: z.string(), scopes: z.array(z.string()).default([]) }))
        .default([]),
      free: z.record(z.string(), z.unknown()).optional(),
    }),
  );
  const root = describeRoot(schema);
  const field = (key: string) => root.children.find((child) => child.key === key)!;

  it('reads the kind of every property', () => {
    expect(Object.fromEntries(root.children.map((child) => [child.key, child.kind]))).toEqual({
      localAccounts: 'boolean',
      name: 'string',
      note: 'text',
      port: 'integer',
      ratio: 'number',
      mode: 'enum',
      secret: 'password',
      logo: 'string',
      tags: 'scalarArray',
      limits: 'object',
      providers: 'objectArray',
      free: 'opaque',
    });
  });

  it('reads the limits of a field and whether it is required', () => {
    expect(field('name')).toMatchObject({ minLength: 1, maxLength: 40, required: true });
    expect(field('port')).toMatchObject({
      minimum: 1,
      maximum: 65535,
      required: false,
      defaultValue: 25,
    });
    expect(field('tags')).toMatchObject({ maxItems: 5 });
    expect(field('mode').options).toEqual([
      { value: 'a', label: 'a' },
      { value: 'b', label: 'b' },
    ]);
    expect(field('secret').writeOnly).toBe(true);
  });
});

describe('describeField', () => {
  it('follows a $ref and merges allOf', () => {
    const root: JsonSchema = {
      $defs: { name: { type: 'string', maxLength: 10, title: 'Name' } },
      type: 'object',
      properties: { a: { $ref: '#/$defs/name' } },
    };
    const node = describeRoot(root);
    expect(node.children[0]).toMatchObject({ kind: 'string', label: 'Name', maxLength: 10 });
    expect(
      resolve(
        { allOf: [{ type: 'object', properties: { x: { type: 'string' } } }, { required: ['x'] }] },
        {},
      ),
    ).toMatchObject({ type: 'object', required: ['x'], properties: { x: { type: 'string' } } });
  });

  it('treats anyOf with null as a nullable field', () => {
    const node = describeField(json(z.string().nullable()), {}, { pointer: '/x', key: 'x' });
    expect(node).toMatchObject({ kind: 'string', nullable: true });
    const number = describeField(
      json(z.number().int().nullable()),
      {},
      { pointer: '/x', key: 'x' },
    );
    expect(number).toMatchObject({ kind: 'integer', nullable: true });
  });

  it('draws a union of objects as a choice, and an array of them as an array of objects', () => {
    const schema = json(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('smtp'), host: z.string() }),
        z.object({ type: z.literal('none') }),
      ]),
    );
    const node = describeField(schema, schema, { pointer: '/t', key: 't' });
    expect(node.kind).toBe('oneOf');
    expect(node.variants).toHaveLength(2);
    const list = describeField(
      json(z.array(z.union([z.string(), z.number()]))),
      {},
      { pointer: '/l', key: 'l' },
    );
    expect(list.kind).toBe('opaque');
  });
});

describe('emptyValue', () => {
  const schema = json(
    z.strictObject({
      on: z.boolean().default(true),
      name: z.string(),
      tags: z.array(z.string()).default([]),
      nested: z
        .strictObject({ n: z.number().default(3), required: z.string() })
        .default({ n: 3, required: 'x' }),
      free: z.string().optional(),
    }),
  );
  const root = describeRoot(schema);

  it('copies a default, so editing the form never edits the schema', () => {
    const value = emptyValue(root) as { tags: string[] };
    value.tags.push('x');
    expect((emptyValue(root) as { tags: string[] }).tags).toEqual([]);
  });
});

describe('prune', () => {
  const schema = json(
    z.strictObject({
      name: z.string().optional(),
      email: z.string().nullable().optional(),
      port: z.number().optional(),
      secret: z.string().meta({ writeOnly: true }).optional(),
      tags: z.array(z.string()).default([]),
      list: z.array(z.strictObject({ id: z.string(), note: z.string().optional() })).default([]),
      nested: z.strictObject({ a: z.string().optional() }).default({}),
    }),
  );
  const root = describeRoot(schema);

  it.each([
    [{ name: '' }, {}],
    [{ port: 0 }, { port: 0 }],
    [{ tags: ['a', '', 'b'] }, { tags: ['a', 'b'] }],
    [{ nested: { a: '' } }, { nested: {} }],
    [{ email: '' }, { email: null }],
    // A key the schema does not name is kept: the form must not drop what it cannot draw.
    [{ other: 1 }, { other: 1 }],
  ])('sends %j as %j', (input, expected) => {
    expect(prune(input, root)).toEqual(expected);
  });
});

describe('variantSeed', () => {
  it('pins const and one-value enum properties', () => {
    expect(
      variantSeed({
        type: 'object',
        properties: {
          type: { const: 'smtp' },
          kind: { enum: ['x'] },
          host: { type: 'string' },
          many: { enum: ['a', 'b'] },
        },
      }),
    ).toEqual({ type: 'smtp', kind: 'x' });
  });
});

describe('omitDefaults (a saved settings form keeps no default)', () => {
  const channels = z.strictObject({
    admin: z.boolean().default(true),
    api: z.boolean().default(true),
  });
  const schema = z.strictObject({
    channels: channels.default(() => channels.parse({})),
    retentionDays: z.number().int().default(365),
    host: z.string().default(''),
    name: z.string(),
    tags: z.array(z.string()).default([]),
  });
  const root = describeRoot(json(schema));

  it('drops the values that equal their default and keeps the ones that differ', () => {
    expect(
      omitDefaults(
        {
          channels: { admin: true, api: true },
          retentionDays: 90,
          host: '',
          name: 'x',
          tags: [],
        },
        root,
      ),
    ).toEqual({ retentionDays: 90, name: 'x' });
  });

  it('lets a later default reach an instance that saved without touching the value', () => {
    // The instance saved with retentionDays at 365 (the default then); the stored object has no such key.
    const stored = omitDefaults({ retentionDays: 365, name: 'x' }, root) as Record<string, unknown>;
    expect('retentionDays' in stored).toBe(false);
    const later = z.strictObject({ ...schema.shape, retentionDays: z.number().int().default(180) });
    expect(later.parse(stored).retentionDays).toBe(180);
  });
});
