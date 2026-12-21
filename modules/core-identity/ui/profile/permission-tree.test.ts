import { describe, expect, it } from 'vitest';
import {
  buildTree,
  count,
  move,
  openForSelection,
  parentKey,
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

  it('lets a node be a permission and have children', () => {
    const node = find('phenotyping.read');
    expect(node.permission?.id).toBe('phenotyping.read');
    expect(node.children.map((child) => child.key)).toEqual(['phenotyping.read.all']);
    expect(node.ids).toEqual(['phenotyping.read', 'phenotyping.read.all']);
  });

  it('ignores a repeated id and an empty id', () => {
    const again = buildTree([perm('a.b'), perm('a.b'), perm('')]);
    expect(again).toHaveLength(1);
    expect(again[0]!.ids).toEqual(['a.b']);
  });

  it('is empty for no permissions', () => {
    expect(buildTree([])).toEqual([]);
  });
});

describe('state and count', () => {
  const cases: [string, string[], 'checked' | 'mixed' | 'unchecked', number, number][] = [
    ['workflows', [], 'unchecked', 0, 4],
    ['workflows', ['workflows.clowm.read'], 'mixed', 1, 4],
    ['workflows', ALL.filter((id) => id.startsWith('workflows.')), 'checked', 4, 4],
    ['workflows.runs.run', ['workflows.runs.run.read'], 'mixed', 1, 2],
    ['workflows.runs.run.read', ['workflows.runs.run.read'], 'checked', 1, 1],
    ['phenotyping.read', ['phenotyping.read.all'], 'mixed', 1, 2],
    ['identity', ['phenotyping.read'], 'unchecked', 0, 1],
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
    // partly selected selects all
    [
      'workflows.runs.run',
      ['workflows.runs.run.read'],
      ['workflows.runs.run.read', 'workflows.runs.run.write'],
    ],
    // fully selected clears all and keeps the rest
    [
      'workflows.runs.run',
      ['workflows.runs.run.read', 'workflows.runs.run.write', 'phenotyping.read'],
      ['phenotyping.read'],
    ],
    // a leaf toggles itself
    [
      'phenotyping.index.read',
      ['phenotyping.read'],
      ['phenotyping.read', 'phenotyping.index.read'],
    ],
    ['phenotyping.index.read', ['phenotyping.index.read'], []],
  ];
  it.each(cases)('%s from %j gives %j (in the order of the list)', (key, from, expected) => {
    const result = toggle(find(key), from, ALL);
    expect(new Set(result)).toEqual(new Set(expected));
    expect(result).toEqual(ALL.filter((id) => expected.includes(id)));
  });

  it('keeps an id it does not know out of the result', () => {
    expect(toggle(find('phenotyping.index'), ['gone.away'], ALL)).toEqual([
      'phenotyping.index.read',
    ]);
  });

  it('never selects a parent that is not a permission, only the ids below it', () => {
    const result = toggle(find('workflows'), [], ALL);
    expect(result.every((id) => ALL.includes(id))).toBe(true);
    expect(result).not.toContain('workflows');
  });
});

describe('visibleNodes and move', () => {
  it('shows only the top level while nothing is open', () => {
    expect(visibleNodes(tree, new Set()).map((node) => node.key)).toEqual([
      'identity',
      'phenotyping',
      'workflows',
    ]);
  });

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
    ['up from the first stays', closed, 'identity', 'up', 'identity', []],
    ['down from the last stays', closed, 'workflows', 'down', 'workflows', []],
    ['first', closed, 'workflows', 'first', 'identity', []],
    ['last', closed, 'identity', 'last', 'workflows', []],
    ['right opens a closed node', closed, 'phenotyping', 'right', 'phenotyping', ['phenotyping']],
    [
      'right enters an open node',
      new Set(['phenotyping']),
      'phenotyping',
      'right',
      'phenotyping.index',
      ['phenotyping'],
    ],
    [
      'right on a leaf stays',
      open,
      'phenotyping.read.all',
      'right',
      'phenotyping.read.all',
      ['phenotyping', 'phenotyping.read'],
    ],
    [
      'left closes an open node',
      open,
      'phenotyping.read',
      'left',
      'phenotyping.read',
      ['phenotyping'],
    ],
    [
      'left on a leaf goes to the parent',
      open,
      'phenotyping.read.all',
      'left',
      'phenotyping.read',
      ['phenotyping', 'phenotyping.read'],
    ],
    ['left on a closed top node stays', closed, 'phenotyping', 'left', 'phenotyping', []],
    ['an unknown key goes to the first node', closed, 'nope', 'down', 'identity', []],
  ];
  it.each(cases)('%s', (_name, expanded, from, direction, focus, opened) => {
    const result = move(tree, expanded, from, direction);
    expect(result.focus).toBe(focus);
    expect([...result.expanded].sort()).toEqual([...opened].sort());
  });

  it('does not change the set it was given', () => {
    const input = new Set<string>();
    move(tree, input, 'phenotyping', 'right');
    expect(input.size).toBe(0);
  });
});

describe('parentKey and openForSelection', () => {
  it('names the parent of a key', () => {
    expect(parentKey('phenotyping.index.read')).toBe('phenotyping.index');
    expect(parentKey('phenotyping')).toBeUndefined();
  });

  it('opens the nodes that hold a selected permission', () => {
    expect([...openForSelection(tree, new Set(['phenotyping.read.all']))].sort()).toEqual([
      'phenotyping',
      'phenotyping.read',
    ]);
    expect(openForSelection(tree, new Set()).size).toBe(0);
  });
});
