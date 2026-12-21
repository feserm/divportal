import { describe, expect, it } from 'vitest';
import { compareModules, parseListing } from './check-image-modules.ts';

const known = ['@divportal/brapi-core', '@divportal/brapi-germplasm', '@divportal/maturity'];

describe('compareModules', () => {
  const cases: [string, string[], string[], { extra: string[]; missing: string[] }][] = [
    [
      'both',
      ['@divportal/maturity'],
      ['@divportal/brapi-core'],
      { extra: ['@divportal/maturity'], missing: ['@divportal/brapi-core'] },
    ],
    [
      'packages that are not modules do not count',
      ['@divportal/kernel', '@divportal/contracts', '@divportal/server', '@divportal/brapi-core'],
      ['@divportal/brapi-core'],
      { extra: [], missing: [] },
    ],
  ];
  it.each(cases)('%s', (_name, found, expected, result) => {
    expect(compareModules(found, known, expected)).toEqual(result);
  });
});

describe('parseListing', () => {
  it('reads links from find output and names from grep output', () => {
    const listing = [
      '/app/apps/server/node_modules/@divportal/kernel',
      '/app/apps/server/node_modules/@divportal/brapi-core',
      '/app/node_modules/.pnpm/node_modules/@divportal/maturity',
      '/app/modules/brapi-core/package.json:  "name": "@divportal/brapi-core",',
      '/app/apps/server/package.json:  "name": "@divportal/server",',
      '/app/node_modules/.pnpm/zod@4/node_modules/zod/package.json:  "name": "zod",',
      '',
    ].join('\n');
    expect(parseListing(listing)).toEqual([
      '@divportal/brapi-core',
      '@divportal/kernel',
      '@divportal/maturity',
      '@divportal/server',
    ]);
  });
});
