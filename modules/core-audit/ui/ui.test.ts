// The pages of core.audit need a permission the module declares, and the loaders surface an API refusal.
import { ApiError } from '@divportal/contracts/client';
import { describe, expect, it } from 'vitest';
import manifest from '../module.ts';
import { loadLogEntry, loadLogs } from './loaders.ts';
import { AUDIT_ROUTES } from './routes.ts';

describe('the pages of core.audit', () => {
  it('need a permission the module declares, and none is public', () => {
    const declared = new Set(Object.keys(manifest.permissions ?? {}));
    for (const route of AUDIT_ROUTES) {
      expect(route.public, route.path).toBeFalsy();
      expect(declared.has(route.permission!), route.path).toBe(true);
    }
  });
});

describe('the loaders', () => {
  const answer = (data: unknown, status = 200) =>
    Promise.resolve(
      status < 400
        ? { data, response: new Response(null, { status }) }
        : { error: { title: 'x', status }, response: new Response(null, { status }) },
    );
  const apiOf = (answers: Record<string, object | number>, seen: unknown[] = []) =>
    ({
      GET: (path: string, options?: unknown) => {
        seen.push([path, options]);
        const value = answers[path];
        return typeof value === 'number' ? answer(undefined, value) : answer(value);
      },
    }) as never;
  const context = (api: never, query = '', params: Record<string, string> = {}) =>
    ({ api, params, url: new URL(`https://x.test/admin?${query}`) }) as never;

  it('throw when the API refuses, instead of returning a response (defect 12)', async () => {
    await expect(loadLogs(context(apiOf({ '/audit': 403 })))).rejects.toBeInstanceOf(ApiError);
    await expect(
      loadLogEntry(context(apiOf({ '/audit/{id}': 404 }), '', { id: 'x' })),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
