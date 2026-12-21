import { describe, expect, it } from 'vitest';
import { KernelStartupError } from './errors.ts';
import { resolveOrder, type GraphNode } from './graph.ts';

const node = (id: string, required: string[] = [], optional: string[] = []): GraphNode => ({
  id,
  required,
  optional,
});

function problemsOf(nodes: GraphNode[]): readonly string[] {
  try {
    resolveOrder('p', nodes);
  } catch (error) {
    if (error instanceof KernelStartupError) return error.problems;
    throw error;
  }
  throw new Error('expected resolveOrder to throw');
}

describe('resolveOrder', () => {
  const orders: [string, GraphNode[], string[]][] = [
    ['a dependency comes first', [node('a', ['b']), node('b')], ['b', 'a']],
    [
      'a diamond',
      [
        node('top', ['left', 'right']),
        node('left', ['base']),
        node('right', ['base']),
        node('base'),
      ],
      ['base', 'left', 'right', 'top'],
    ],
    [
      'an optional dependency that is present counts',
      [node('a', [], ['b']), node('b')],
      ['b', 'a'],
    ],
    ['an optional dependency that is absent is ignored', [node('a', [], ['zzz'])], ['a']],
  ];

  it.each(orders)('%s', (_name, nodes, expected) => {
    expect(resolveOrder('p', nodes)).toEqual(expected);
  });

  const failures: [string, GraphNode[], string[]][] = [
    [
      'a missing dependency names the path and the profile',
      [node('brapi.germplasm', ['brapi.core'])],
      ['brapi.germplasm → brapi.core (not in profile "p")'],
    ],
    ['a two-module cycle', [node('a', ['b']), node('b', ['a'])], ['dependency cycle: a → b → a']],
    [
      'a cycle through an optional dependency is still a cycle',
      [node('a', [], ['b']), node('b', ['a'])],
      ['dependency cycle: a → b → a'],
    ],
  ];

  it.each(failures)('%s', (_name, nodes, expected) => {
    expect(problemsOf(nodes)).toEqual(expected);
  });
});
