import { describe, expect, it } from 'vitest';
import { compareModules, parseListing } from './check-image-modules.ts';

const known = ['@divportal/brapi-core', '@divportal/brapi-germplasm', '@divportal/maturity'];

describe('compareModules', () => {
  const cases: [string, string[], string[], { extra: string[]; missing: string[] }][] = [
    [
      'exactly the profile',
      ['@divportal/brapi-core'],
      ['@divportal/brapi-core'],
      { extra: [], missing: [] },
    ],
    ['no modules, none expected', [], [], { extra: [], missing: [] }],
    [
      'a module outside the profile is present',
      ['@divportal/brapi-core', '@divportal/maturity'],
      ['@divportal/brapi-core'],
      { extra: ['@divportal/maturity'], missing: [] },
    ],
    [
      'a module of the profile is missing',
      ['@divportal/brapi-core'],
      ['@divportal/brapi-core', '@divportal/brapi-germplasm'],
      { extra: [], missing: ['@divportal/brapi-germplasm'] },
    ],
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

  it('counts a module once however often it is found', () => {
    expect(compareModules(['@divportal/maturity', '@divportal/maturity'], known, [])).toEqual({
      extra: ['@divportal/maturity'],
      missing: [],
    });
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

  it('finds a module that only exists as a directory, without a link', () => {
    expect(parseListing('/app/modules/x/package.json:  "name": "@divportal/maturity",')).toEqual([
      '@divportal/maturity',
    ]);
  });

  it('finds a module that only exists as a hidden link', () => {
    expect(parseListing('/app/node_modules/.pnpm/node_modules/@divportal/maturity')).toEqual([
      '@divportal/maturity',
    ]);
  });

  it('is empty for an empty listing', () => {
    expect(parseListing('')).toEqual([]);
  });
});
