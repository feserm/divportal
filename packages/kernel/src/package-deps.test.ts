import { describe, expect, it } from 'vitest';
import { computeModuleDependencies, type PackageDeps } from './package-deps.ts';

const modulePackages = new Set([
  '@divportal/brapi-core',
  '@divportal/brapi-phenotyping',
  '@divportal/collections',
]);
const isModule = (name: string) => modulePackages.has(name);

describe('computeModuleDependencies', () => {
  const cases: [string, PackageDeps, { required: string[]; optional: string[] }][] = [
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
