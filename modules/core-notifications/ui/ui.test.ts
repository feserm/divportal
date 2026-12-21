// The pages of core.notifications need a permission the module declares, and none is public.
import { describe, expect, it } from 'vitest';
import manifest from '../module.ts';
import { NOTIFICATION_ROUTES } from './routes.ts';

describe('the pages of core.notifications', () => {
  it('need a permission the module declares, and none is public', () => {
    const declared = new Set(Object.keys(manifest.permissions ?? {}));
    for (const route of NOTIFICATION_ROUTES) {
      expect(route.public, route.path).toBeFalsy();
      expect(declared.has(route.permission!), route.path).toBe(true);
    }
  });
});
