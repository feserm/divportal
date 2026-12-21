import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffOpenApi, markdown, report } from './openapi-diff.ts';

type Obj = Record<string, unknown>;

const json = (schema: unknown) => ({ content: { 'application/json': { schema } } });
const object = (properties: Obj, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
});
const query = (name: string, schema: unknown, required = false) => ({
  name,
  in: 'query',
  required,
  schema,
});

/** A document with one `GET /things`; `change` edits the operation. */
function document(change: (operation: Obj) => void = () => {}, extra: Obj = {}): Obj {
  const operation: Obj = {
    'x-permission': 'm.things.v1.read',
    security: [{ HTTPBearer: [] }, { APIKeyHeader: [] }],
    parameters: [query('page', { type: 'string', pattern: '^\\d{1,9}$' })],
    responses: {
      200: json(
        object({ id: { type: 'string' }, name: { type: 'string' }, kind: { enum: ['a', 'b'] } }, [
          'id',
          'name',
        ]),
      ),
      401: { description: 'no token' },
    },
  };
  change(operation);
  return {
    openapi: '3.1.0',
    info: { title: 't', version: '1' },
    paths: { '/things': { get: operation } },
    components: {
      securitySchemes: {
        HTTPBearer: { type: 'http', scheme: 'bearer' },
        APIKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
    },
    ...extra,
  };
}

const post = (operation: Obj) => {
  operation.requestBody = {
    required: true,
    ...json(object({ title: { type: 'string', maxLength: 100 } }, ['title'])),
  };
};

const answer = (operation: Obj): Obj =>
  (((operation.responses as Obj)['200'] as Obj).content as Obj)['application/json'] as Obj;
const answerSchema = (operation: Obj): Obj => answer(operation).schema as Obj;
const props = (operation: Obj): Obj => answerSchema(operation).properties as Obj;

describe('diffOpenApi: what breaks a client', () => {
  type Change = (operation: Obj) => void;
  const none: Change = () => {};
  // [what happened, how the base looks, how the head looks, a part of the finding]
  const breaking: [string, Change, Change, string][] = [
    ['a removed response field', none, (o) => delete props(o).name, 'field name removed'],
    [
      'a response field that is no longer always sent',
      none,
      (o) => (answerSchema(o).required = ['id']),
      'field name is no longer always sent',
    ],
    [
      'a response type that changes',
      none,
      (o) => (props(o).id = { type: 'integer' }),
      'type now also allows integer',
    ],
    [
      'a removed enum value',
      none,
      (o) => (props(o).kind = { enum: ['a'] }),
      'enum value "b" removed',
    ],
    [
      'a removed response status',
      none,
      (o) => delete (o.responses as Obj)['401'],
      'response 401 removed',
    ],
    ['a removed query parameter', none, (o) => (o.parameters = []), 'parameter query page removed'],
    [
      'a query parameter that is now required',
      none,
      (o) => (o.parameters = [query('page', { type: 'string', pattern: '^\\d{1,9}$' }, true)]),
      'parameter query page is now required',
    ],
    [
      'an operation that now needs a token',
      (o) => (delete o.security, delete o['x-permission']),
      none,
      'now needs a token',
    ],
    [
      'a route that stops being public',
      (o) => ((o['x-public'] = true), delete o.security),
      (o) => delete o['x-public'],
      'no longer public',
    ],
  ];

  it.each(breaking)('fails %s', (_name, changeBase, changeHead, expected) => {
    const diff = diffOpenApi(document(changeBase), document(changeHead));
    expect(diff.firstContract).toBe(false);
    expect(diff.breaking.join('\n')).toContain(expected);
  });

  const additive: [string, (operation: Obj) => void, string][] = [
    ['a new response field', (o) => (props(o).extra = { type: 'string' }), 'field extra added'],
    [
      'a new optional query parameter',
      (o) => (o.parameters = [...(o.parameters as unknown[]), query('q', { type: 'string' })]),
      'parameter query q added',
    ],
  ];

  it.each(additive)('allows %s', (_name, change, expected) => {
    const diff = diffOpenApi(document(), document(change));
    expect(diff.breaking).toEqual([]);
    if (expected) expect(diff.additive.join('\n')).toContain(expected);
  });

  it('allows a looser bound on a parameter and says so', () => {
    const bounded = (maxLength: number) => (o: Obj) =>
      (o.parameters = [query('page', { type: 'string', maxLength })]);
    const diff = diffOpenApi(document(bounded(3)), document(bounded(5)));
    expect(diff.breaking).toEqual([]);
    expect(diff.additive).toEqual(['GET /things parameter query page: maxLength 3 → 5']);
    expect(diffOpenApi(document(bounded(5)), document(bounded(3))).breaking).toEqual([
      'GET /things parameter query page: maxLength 5 → 3 (stricter)',
    ]);
  });

  it('allows a new path, a new method and a new security scheme, and says so', () => {
    const head = document();
    (head.paths as Obj)['/more'] = { get: { responses: { 200: { description: 'ok' } } } };
    asObj(asObj(head.paths)['/things']).post = {
      responses: { 200: { description: 'ok' } },
    };
    (asObj(head.components).securitySchemes as Obj).OAuth = { type: 'oauth2' };
    const diff = diffOpenApi(document(), head);
    expect(diff.breaking).toEqual([]);
    expect(diff.additive).toEqual([
      'POST /things: added',
      'GET /more: added',
      'security scheme OAuth: added',
    ]);
  });
});

describe('diffOpenApi: removals', () => {
  it('fails a removed path', () => {
    const head = document();
    delete (head.paths as Obj)['/things'];
    (head.paths as Obj)['/other'] = {};
    expect(diffOpenApi(document(), head).breaking).toEqual(['GET /things: removed']);
  });
});

describe('diffOpenApi: a request', () => {
  const withBody = (change: (body: Obj) => void = () => {}) =>
    document((o) => {
      post(o);
      change(o.requestBody as Obj);
    });
  const schemaOf = (body: Obj): Obj => asObj(asObj(asObj(body.content)['application/json']).schema);

  const breaking: [string, (body: Obj) => void, string][] = [
    [
      'a new required field',
      (b) => {
        schemaOf(b).properties = { ...asObj(schemaOf(b).properties), note: { type: 'string' } };
        schemaOf(b).required = ['title', 'note'];
      },
      'field note added (required)',
    ],
    ['a removed field', (b) => delete asObj(schemaOf(b).properties).title, 'field title removed'],
  ];
  it.each(breaking)('fails %s', (_name, change, expected) => {
    const diff = diffOpenApi(withBody(), withBody(change));
    expect(diff.breaking.length).toBeGreaterThan(0);
    if (expected) expect(diff.breaking.join('\n')).toContain(expected);
  });

  it('fails a body that is now required and one that is gone', () => {
    const optional = document(
      (o) => (o.requestBody = { required: false, ...json(object({}, [])) }),
    );
    const required = document((o) => (o.requestBody = { required: true, ...json(object({}, [])) }));
    expect(diffOpenApi(optional, required).breaking).toEqual([
      'GET /things: request body is now required',
    ]);
    expect(diffOpenApi(required, document()).breaking).toEqual([
      'GET /things: request body removed',
    ]);
    expect(diffOpenApi(document(), required).breaking).toEqual([
      'GET /things: request body added (required)',
    ]);
  });
});

const asObj = (value: unknown): Obj => value as Obj;

describe('diffOpenApi: references', () => {
  const withRef = (properties: Obj): Obj =>
    document(
      (o) => {
        ((o.responses as Obj)['200'] as Obj).content = {
          'application/json': { schema: { $ref: '#/components/schemas/Thing' } },
        };
      },
      {
        components: {
          schemas: { Thing: object(properties, ['id']) },
          securitySchemes: asObj(document().components).securitySchemes,
        },
      },
    );

  it('follows a $ref on both sides', () => {
    const diff = diffOpenApi(
      withRef({ id: { type: 'string' }, name: { type: 'string' } }),
      withRef({ id: { type: 'string' } }),
    );
    expect(diff.breaking.join('\n')).toContain('field name removed');
  });

  it('does not loop on a schema that contains itself', () => {
    const tree = (extra: Obj) => ({
      type: 'object',
      properties: { child: { $ref: '#/components/schemas/Thing' }, ...extra },
    });
    const diff = diffOpenApi(
      withRef({ id: { type: 'string' }, child: tree({}) }),
      withRef({ id: { type: 'string' }, child: tree({ more: { type: 'string' } }) }),
    );
    expect(diff.breaking).toEqual([]);
    expect(diff.additive.join('\n')).toContain('field more added');
  });
});

describe('a document with no paths', () => {
  const empty = { openapi: '3.1.0', info: { title: 't', version: '1' }, paths: {} };

  it('is the first contract: it passes, and says so', () => {
    const diff = diffOpenApi(empty, document());
    expect(diff.firstContract).toBe(true);
    expect(diff.breaking).toEqual([]);
    expect(diff.additive).toContain('GET /things: added');
    const { text, passed } = report(diff, 'v0.9.0');
    expect(passed).toBe(true);
    expect(text).toContain('v0.9.0 has no v1 path: this document is the first contract');
  });
});

describe('the report', () => {
  it('lists what breaks, and fails', () => {
    const head = document();
    delete asObj(head.paths)['/things'];
    asObj(head.paths)['/other'] = {};
    const { text, passed } = report(diffOpenApi(document(), head), 'v0.10.0');
    expect(passed).toBe(false);
    expect(text).toContain('Compared with v0.10.0.');
    expect(text).toContain('Breaking changes (1)');
    expect(text).toContain('  - GET /things: removed');
    expect(markdown(diffOpenApi(document(), head), 'v0.10.0')).toContain('BREAKING');
  });
});

describe('the committed document', () => {
  const file = resolve(import.meta.dirname, '../apps/web/src/generated/openapi-v1.json');
  const committed = JSON.parse(readFileSync(file, 'utf8')) as Obj;

  // DivPortal has no v1 route yet (docs/backlog.md), so the document may have no paths: it is then a first contract.
  it('is compatible with itself', () => {
    expect(diffOpenApi(committed, committed)).toEqual({
      breaking: [],
      additive: [],
      firstContract: Object.keys(asObj(committed.paths)).length === 0,
    });
  });
});
