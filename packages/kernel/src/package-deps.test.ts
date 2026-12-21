import { describe, expect, it } from 'vitest';
import {
  computeModuleDependencies,
  packageNameForModule,
  type PackageDeps,
} from './package-deps.ts';

const modulePackages = new Set([
  '@divportal/brapi-core',
  '@divportal/brapi-phenotyping',
  '@divportal/collections',
]);
const isModule = (name: string) => modulePackages.has(name);

describe('computeModuleDependencies', () => {
  const cases: [string, PackageDeps, { required: string[]; optional: string[] }][] = [
    ['no dependencies', {}, { required: [], optional: [] }],
    [
      'module packages in dependencies are required',
      {
        dependencies: {
          '@divportal/collections': 'workspace:*',
          '@divportal/brapi-core': 'workspace:*',
        },
      },
      { required: ['@divportal/brapi-core', '@divportal/collections'], optional: [] },
    ],
    [
      'other packages are ignored, also @divportal ones that are not modules',
      {
        dependencies: {
          zod: '^4',
          '@divportal/kernel': 'workspace:*',
          '@divportal/contracts': 'workspace:*',
        },
      },
      { required: [], optional: [] },
    ],
    [
      'optional peer dependencies are optional',
      {
        peerDependencies: { '@divportal/brapi-phenotyping': 'workspace:*' },
        peerDependenciesMeta: { '@divportal/brapi-phenotyping': { optional: true } },
      },
      { required: [], optional: ['@divportal/brapi-phenotyping'] },
    ],
    [
      'a peer dependency not marked optional is not a module dependency',
      { peerDependencies: { '@divportal/brapi-phenotyping': 'workspace:*' } },
      { required: [], optional: [] },
    ],
    [
      'peerDependenciesMeta without a peer entry declares nothing',
      { peerDependenciesMeta: { '@divportal/brapi-phenotyping': { optional: true } } },
      { required: [], optional: [] },
    ],
    [
      'a package in both lists is required',
      {
        dependencies: { '@divportal/brapi-phenotyping': 'workspace:*' },
        peerDependencies: { '@divportal/brapi-phenotyping': 'workspace:*' },
        peerDependenciesMeta: { '@divportal/brapi-phenotyping': { optional: true } },
      },
      { required: ['@divportal/brapi-phenotyping'], optional: [] },
    ],
  ];

  it.each(cases)('%s', (_name, pkg, expected) => {
    expect(computeModuleDependencies(pkg, isModule)).toEqual(expected);
  });

  it('does not read devDependencies', () => {
    const pkg = {
      devDependencies: { '@divportal/brapi-phenotyping': 'workspace:*' },
    } as PackageDeps;
    expect(computeModuleDependencies(pkg, isModule)).toEqual({ required: [], optional: [] });
  });
});

describe('packageNameForModule', () => {
  it.each([
    ['brapi.germplasm', '@divportal/brapi-germplasm'],
    ['core.ui-shell', '@divportal/core-ui-shell'],
    ['maturity', '@divportal/maturity'],
  ])('%s → %s', (id, name) => {
    expect(packageNameForModule(id)).toBe(name);
  });
});
