// The walker's own tests: which routes it reports, and which files it reads.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findContractTestFiles, pathOf, v1RoutesWithoutContractTest } from './v1-contract.ts';

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'v1-walker-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}
const routes: { method: 'get' | 'post'; path: string }[] = [
  { method: 'get', path: '/programs' },
  { method: 'get', path: '/studies/{id}' },
  { method: 'post', path: '/collections' },
];

describe('v1RoutesWithoutContractTest()', () => {
  it('reports a route that no contract-test file names, sorted', () => {
    const root = tree({
      'a/programs.contract.test.ts': "v1ContractTests(listPrograms, ctx); // 'GET /programs'",
      'b/node_modules/x/ignored.contract.test.ts': "v1ContractTests(x); 'POST /collections'",
    });
    const files = findContractTestFiles([root]);
    expect(files).toHaveLength(1);
    expect(v1RoutesWithoutContractTest(routes, files)).toEqual([
      'GET /studies/{id}',
      'POST /collections',
    ]);
  });

  it('does not count a file that names the route but never calls the harness, or a route in a comment-free name clash', () => {
    const root = tree({
      'a/x.contract.test.ts': "it('GET /programs', () => {}); // no harness call here",
      'b/y.contract.test.ts': "v1ContractTests(r, c); 'GET /programs/{id}'",
    });
    expect(v1RoutesWithoutContractTest(routes, findContractTestFiles([root]))).toEqual([
      'GET /programs',
      'GET /studies/{id}',
      'POST /collections',
    ]);
  });

  it('is empty when every route is covered', () => {
    const root = tree({
      'a.contract.test.ts':
        "v1ContractTests(a, c); 'GET /programs'; 'GET /studies/{id}'; \"POST /collections\"",
    });
    expect(v1RoutesWithoutContractTest(routes, findContractTestFiles([root]))).toEqual([]);
  });
});

describe('pathOf()', () => {
  it('fills the parameters (encoded) and appends the query', () => {
    const ctx = {
      call: () => Promise.reject(new Error('unused')),
      token: '',
      tokenWithoutScope: '',
    };
    expect(
      pathOf({ path: '/studies/{id}' }, { ...ctx, params: { id: 'a b/c' } }, { page: '1' }),
    ).toBe('/studies/a%20b%2Fc?page=1');
    expect(pathOf({ path: '/programs' }, ctx)).toBe('/programs');
    expect(() => pathOf({ path: '/studies/{id}' }, ctx)).toThrow(/no value for \{id\}/);
  });
});
