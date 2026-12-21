// The two pure parts of public-api: the CORS origin rule and the document builder.
import { createRoute, z } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { buildSpec, isOrigin, settingsSchema } from './module.ts';

describe('settingsSchema', () => {
  it.each([
    ['https://app.example.org', true],
    ['*', false],
    ['https://*.example.org', false],
    ['https://app.example.org/path', false],
    ['javascript:alert(1)', false],
    ['https://user@app.example.org', false],
  ])('isOrigin(%s) is %s', (value, expected) => {
    expect(isOrigin(value)).toBe(expected);
    expect(settingsSchema.safeParse({ corsOrigins: [value] }).success).toBe(expected);
  });
});

describe('buildSpec()', () => {
  const route = createRoute({
    method: 'get',
    path: '/things',
    permission: 'x.things.v1.read',
    responses: {
      200: {
        description: 'ok',
        content: { 'application/json': { schema: z.object({ a: z.string() }) } },
      },
    },
  });
  const internal = createRoute({
    method: 'get',
    path: '/secret',
    permission: 'x.things.read',
    responses: { 200: { description: 'ok' } },
  });
  const routes = [
    { module: 'x', surface: 'v1' as const, route, handler: (() => undefined) as never },
    {
      module: 'x',
      surface: 'internal' as const,
      route: internal,
      handler: (() => undefined) as never,
    },
  ];
  const defaults = settingsSchema.parse({});

  it('describes the v1 routes only, with the permission each needs', () => {
    const document = buildSpec(routes, defaults);
    expect(Object.keys(document.paths ?? {})).toEqual(['/things']);
    expect(document.paths?.['/things']?.get).toMatchObject({ 'x-permission': 'x.things.v1.read' });
    expect(document.info).toEqual({
      title: 'Public API',
      version: '1',
      description: 'The public API, version 1.',
    });
    expect(document.servers).toBeUndefined();
  });
});
