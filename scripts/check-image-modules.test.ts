import { describe, expect, it } from 'vitest';
import { compareModules, parseListing } from './check-image-modules.ts';

const known = ['@scorpion/brapi-core', '@scorpion/brapi-germplasm', '@scorpion/maturity'];

describe('compareModules', () => {
  const cases: [string, string[], string[], { extra: string[]; missing: string[] }][] = [
    [
      'exactly the profile',
      ['@scorpion/brapi-core'],
      ['@scorpion/brapi-core'],
      { extra: [], missing: [] },
    ],
    ['no modules, none expected', [], [], { extra: [], missing: [] }],
    [
      'a module outside the profile is present',
      ['@scorpion/brapi-core', '@scorpion/maturity'],
      ['@scorpion/brapi-core'],
      { extra: ['@scorpion/maturity'], missing: [] },
    ],
    [
      'a module of the profile is missing',
      ['@scorpion/brapi-core'],
      ['@scorpion/brapi-core', '@scorpion/brapi-germplasm'],
      { extra: [], missing: ['@scorpion/brapi-germplasm'] },
    ],
    [
      'both',
      ['@scorpion/maturity'],
      ['@scorpion/brapi-core'],
      { extra: ['@scorpion/maturity'], missing: ['@scorpion/brapi-core'] },
    ],
    [
      'packages that are not modules do not count',
      ['@scorpion/kernel', '@scorpion/contracts', '@scorpion/server', '@scorpion/brapi-core'],
      ['@scorpion/brapi-core'],
      { extra: [], missing: [] },
    ],
  ];
  it.each(cases)('%s', (_name, found, expected, result) => {
    expect(compareModules(found, known, expected)).toEqual(result);
  });

  it('counts a module once however often it is found', () => {
    expect(compareModules(['@scorpion/maturity', '@scorpion/maturity'], known, [])).toEqual({
      extra: ['@scorpion/maturity'],
      missing: [],
    });
  });
});

describe('parseListing', () => {
  it('reads links from find output and names from grep output', () => {
    const listing = [
      '/app/apps/server/node_modules/@scorpion/kernel',
      '/app/apps/server/node_modules/@scorpion/brapi-core',
      '/app/node_modules/.pnpm/node_modules/@scorpion/maturity',
      '/app/modules/brapi-core/package.json:  "name": "@scorpion/brapi-core",',
      '/app/apps/server/package.json:  "name": "@scorpion/server",',
      '/app/node_modules/.pnpm/zod@4/node_modules/zod/package.json:  "name": "zod",',
      '',
    ].join('\n');
    expect(parseListing(listing)).toEqual([
      '@scorpion/brapi-core',
      '@scorpion/kernel',
      '@scorpion/maturity',
      '@scorpion/server',
    ]);
  });

  it('finds a module that only exists as a directory, without a link', () => {
    expect(parseListing('/app/modules/x/package.json:  "name": "@scorpion/maturity",')).toEqual([
      '@scorpion/maturity',
    ]);
  });

  it('finds a module that only exists as a hidden link', () => {
    expect(parseListing('/app/node_modules/.pnpm/node_modules/@scorpion/maturity')).toEqual([
      '@scorpion/maturity',
    ]);
  });

  it('is empty for an empty listing', () => {
    expect(parseListing('')).toEqual([]);
  });
});
