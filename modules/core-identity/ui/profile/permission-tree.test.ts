import { describe, expect, it } from 'vitest';
import {
  buildTree,
  count,
  move,
  openForSelection,
  stateOf,
  toggle,
  visibleNodes,
  type Move,
  type TreeNode,
} from './permission-tree.ts';

const perm = (id: string) => ({ id, description: `Does ${id}` });
const PERMISSIONS = [
  'workflows.runs.run.read',
  'workflows.runs.run.write',
  'workflows.runs.definition.read',
  'workflows.clowm.read',
  'phenotyping.index.read',
  'phenotyping.read',
  'phenotyping.read.all',
  'identity.token.manage',
].map(perm);
const ALL = PERMISSIONS.map((p) => p.id);
const tree = buildTree(PERMISSIONS);
const find = (key: string): TreeNode => {
  const search = (nodes: TreeNode[]): TreeNode | undefined => {
    for (const node of nodes) {
      if (node.key === key) return node;
      const inner = search(node.children);
      if (inner) return inner;
    }
    return undefined;
  };
  const node = search(tree);
  if (!node) throw new Error(`no node ${key}`);
  return node;
};

describe('buildTree', () => {
  it('makes one node per dotted segment, sorted by label', () => {
    expect(tree.map((node) => node.label)).toEqual(['identity', 'phenotyping', 'workflows']);
    expect(find('workflows').children.map((node) => node.key)).toEqual([
      'workflows.clowm',
      'workflows.runs',
    ]);
    expect(find('workflows.runs.run').children.map((node) => node.label)).toEqual([
      'read',
      'write',
    ]);
  });

  it('gives every node the ids at and below it', () => {
    expect(find('workflows').ids).toEqual(ALL.filter((id) => id.startsWith('workflows.')).sort());
    expect(find('workflows.runs.run.read').ids).toEqual(['workflows.runs.run.read']);
  });
});

describe('state and count', () => {
  const cases: [string, string[], 'checked' | 'mixed' | 'unchecked', number, number][] = [
    ['workflows', [], 'unchecked', 0, 4],
    ['workflows', ['workflows.clowm.read'], 'mixed', 1, 4],
    ['workflows', ALL.filter((id) => id.startsWith('workflows.')), 'checked', 4, 4],
  ];
  it.each(cases)('%s with %j is %s (%i of %i)', (key, selected, state, chosen, total) => {
    const set = new Set(selected);
    expect(stateOf(find(key), set)).toBe(state);
    expect(count(find(key), set)).toEqual({ selected: chosen, total });
  });
});

describe('toggle', () => {
  const cases: [string, string[], string[]][] = [
    // unchecked selects every leaf below
    ['workflows.runs.run', [], ['workflows.runs.run.read', 'workflows.runs.run.write']],
    // fully selected clears all and keeps the rest
    [
      'workflows.runs.run',
      ['workflows.runs.run.read', 'workflows.runs.run.write', 'phenotyping.read'],
      ['phenotyping.read'],
    ],
  ];
  it.each(cases)('%s from %j gives %j (in the order of the list)', (key, from, expected) => {
    const result = toggle(find(key), from, ALL);
    expect(new Set(result)).toEqual(new Set(expected));
    expect(result).toEqual(ALL.filter((id) => expected.includes(id)));
  });

  it('never selects a parent that is not a permission, only the ids below it', () => {
    const result = toggle(find('workflows'), [], ALL);
    expect(result.every((id) => ALL.includes(id))).toBe(true);
    expect(result).not.toContain('workflows');
  });
});

describe('visibleNodes and move', () => {
  it('shows the children of an open node, in order', () => {
    expect(
      visibleNodes(tree, new Set(['phenotyping', 'phenotyping.read'])).map((node) => node.key),
    ).toEqual([
      'identity',
      'phenotyping',
      'phenotyping.index',
      'phenotyping.read',
      'phenotyping.read.all',
      'workflows',
    ]);
  });

  const closed = new Set<string>();
  const open = new Set(['phenotyping', 'phenotyping.read']);
  const cases: [string, Set<string>, string, Move, string, string[]][] = [
    ['down from the first', closed, 'identity', 'down', 'phenotyping', []],
    ['right opens a closed node', closed, 'phenotyping', 'right', 'phenotyping', ['phenotyping']],
    [
      'left on a leaf goes to the parent',
      open,
      'phenotyping.read.all',
      'left',
      'phenotyping.read',
      ['phenotyping', 'phenotyping.read'],
    ],
  ];
  it.each(cases)('%s', (_name, expanded, from, direction, focus, opened) => {
    const result = move(tree, expanded, from, direction);
    expect(result.focus).toBe(focus);
    expect([...result.expanded].sort()).toEqual([...opened].sort());
  });
});

describe('parentKey and openForSelection', () => {
  it('opens the nodes that hold a selected permission', () => {
    expect([...openForSelection(tree, new Set(['phenotyping.read.all']))].sort()).toEqual([
      'phenotyping',
      'phenotyping.read',
    ]);
    expect(openForSelection(tree, new Set()).size).toBe(0);
  });
});
