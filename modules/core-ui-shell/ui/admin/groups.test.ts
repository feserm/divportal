import { describe, expect, it } from 'vitest';
import { groupPermissions, togglePermission } from './groups.ts';

const info = (id: string, module: string, description = `About ${id}`) => ({
  id,
  module,
  description,
});

describe('groupPermissions', () => {
  it('groups by the declaring module, sorted, each group sorted by id without repeats', () => {
    expect(
      groupPermissions([
        info('core.settings.read', 'core.settings'),
        info('core.identity.user.read', 'core.identity'),
        info('core.identity.me.read', 'core.identity'),
        info('backup.run', 'backup'),
        info('core.identity.me.read', 'core.identity'),
      ]),
    ).toEqual([
      { module: 'backup', permissions: [info('backup.run', 'backup')] },
      {
        module: 'core.identity',
        permissions: [
          info('core.identity.me.read', 'core.identity'),
          info('core.identity.user.read', 'core.identity'),
        ],
      },
      { module: 'core.settings', permissions: [info('core.settings.read', 'core.settings')] },
    ]);
  });
});

describe('changing a set', () => {
  it('turns one permission on and off, keeping the order and not repeating', () => {
    expect(togglePermission(['b', 'd'], 'c', true)).toEqual(['b', 'c', 'd']);
    expect(togglePermission(['b', 'c'], 'c', true)).toEqual(['b', 'c']);
    expect(togglePermission(['b', 'c'], 'c', false)).toEqual(['b']);
    expect(togglePermission(['b'], 'x', false)).toEqual(['b']);
  });
});
