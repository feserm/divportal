import { describe, expect, it } from 'vitest';
import {
  computeModuleDependencies,
  packageNameForModule,
  type PackageDeps,
} from './package-deps.ts';

const modulePackages = new Set([
  '@scorpion/brapi-core',
  '@scorpion/brapi-phenotyping',
  '@scorpion/collections',
]);
const isModule = (name: string) => modulePackages.has(name);

describe('computeModuleDependencies', () => {
  const cases: [string, PackageDeps, { required: string[]; optional: string[] }][] = [
    ['no dependencies', {}, { required: [], optional: [] }],
    [
      'module packages in dependencies are required',
      {
        dependencies: {
          '@scorpion/collections': 'workspace:*',
          '@scorpion/brapi-core': 'workspace:*',
        },
      },
      { required: ['@scorpion/brapi-core', '@scorpion/collections'], optional: [] },
    ],
    [
      'other packages are ignored, also @scorpion ones that are not modules',
      {
        dependencies: {
          zod: '^4',
          '@scorpion/kernel': 'workspace:*',
          '@scorpion/contracts': 'workspace:*',
        },
      },
      { required: [], optional: [] },
    ],
    [
      'optional peer dependencies are optional',
      {
        peerDependencies: { '@scorpion/brapi-phenotyping': 'workspace:*' },
        peerDependenciesMeta: { '@scorpion/brapi-phenotyping': { optional: true } },
      },
      { required: [], optional: ['@scorpion/brapi-phenotyping'] },
    ],
    [
      'a peer dependency not marked optional is not a module dependency',
      { peerDependencies: { '@scorpion/brapi-phenotyping': 'workspace:*' } },
      { required: [], optional: [] },
    ],
    [
      'peerDependenciesMeta without a peer entry declares nothing',
      { peerDependenciesMeta: { '@scorpion/brapi-phenotyping': { optional: true } } },
      { required: [], optional: [] },
    ],
    [
      'a package in both lists is required',
      {
        dependencies: { '@scorpion/brapi-phenotyping': 'workspace:*' },
        peerDependencies: { '@scorpion/brapi-phenotyping': 'workspace:*' },
        peerDependenciesMeta: { '@scorpion/brapi-phenotyping': { optional: true } },
      },
      { required: ['@scorpion/brapi-phenotyping'], optional: [] },
    ],
  ];

  it.each(cases)('%s', (_name, pkg, expected) => {
    expect(computeModuleDependencies(pkg, isModule)).toEqual(expected);
  });

  it('does not read devDependencies', () => {
    const pkg = {
      devDependencies: { '@scorpion/brapi-phenotyping': 'workspace:*' },
    } as PackageDeps;
    expect(computeModuleDependencies(pkg, isModule)).toEqual({ required: [], optional: [] });
  });
});

describe('packageNameForModule', () => {
  it.each([
    ['brapi.germplasm', '@scorpion/brapi-germplasm'],
    ['core.ui-shell', '@scorpion/core-ui-shell'],
    ['maturity', '@scorpion/maturity'],
  ])('%s → %s', (id, name) => {
    expect(packageNameForModule(id)).toBe(name);
  });
});
