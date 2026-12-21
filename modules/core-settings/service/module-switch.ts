// The operator's runtime switch of modules (DivPortal ADR-0003, section 6). The states themselves are the
// kernel's (`ctx.modules`); this service stores the switch, checks who may change it and which modules
// can be switched, and reads the stored rows for the kernel through `kernel.moduleSwitch`.
import { Invalid, NotFound, type Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import type { ModuleContext, ModuleStateView } from '@divportal/kernel';
import { moduleSwitch } from '../db/schema.ts';
import { PERMISSION_SETTINGS_READ, PERMISSION_SETTINGS_WRITE } from './permissions.ts';
import { SETTINGS_CACHE_TTL_MS } from './settings.ts';

export interface ModuleSwitchService {
  /** Needs `core.settings.read`. Every loaded module with its state, its reasons and whether it can be switched. */
  list(actor: Actor): Promise<ModuleStateView[]>;
  /**
   * Needs `core.settings.write`. Switches a module on or off and returns its new state. `NotFound` for a
   * module that is not loaded, `Invalid` for one that cannot be switched.
   */
  set(actor: Actor, moduleId: string, enabled: boolean): Promise<ModuleStateView>;
}

export interface ModuleSwitchInternals extends ModuleSwitchService {
  /** The stored switches, for the kernel (`kernel.moduleSwitch`). Cached like the settings. */
  read(): Promise<ReadonlyMap<string, boolean>>;
}

export interface ModuleSwitchOptions {
  cacheTtlMs?: number;
  now?: () => number;
}

export function createModuleSwitchService(
  ctx: Pick<ModuleContext, 'db' | 'events' | 'modules'>,
  deps: { authz: Pick<AuthzService, 'require'> },
  options: ModuleSwitchOptions = {},
): ModuleSwitchInternals {
  const ttl = options.cacheTtlMs ?? SETTINGS_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  let cached: { value: ReadonlyMap<string, boolean>; readAt: number } | undefined;
  /** Bumped by every write; a read that raced with one does not cache its result. */
  let generation = 0;

  async function read(): Promise<ReadonlyMap<string, boolean>> {
    if (cached && now() - cached.readAt < ttl) return cached.value;
    const before = generation;
    const rows = await ctx.db.select().from(moduleSwitch);
    const value = new Map(rows.map((row) => [row.moduleId, row.enabled]));
    if (before === generation) cached = { value, readAt: now() };
    return value;
  }

  return {
    read,
    async list(actor) {
      await deps.authz.require(actor, PERMISSION_SETTINGS_READ);
      return ctx.modules.states();
    },
    async set(actor, moduleId, enabled) {
      await deps.authz.require(actor, PERMISSION_SETTINGS_WRITE);
      const current = (await ctx.modules.states()).find((view) => view.id === moduleId);
      if (!current) throw new NotFound(`No module "${moduleId}" is loaded.`);
      if (!current.switchable) {
        const why =
          current.kind === 'core' ? 'It is a core module.' : 'Another loaded module requires it.';
        throw new Invalid(`The module "${moduleId}" cannot be switched off. ${why}`, [
          { in: 'path', path: 'module', message: why },
        ]);
      }
      const changedBy = actor.kind === 'user' ? actor.userId : null;
      await ctx.db.tx(async (tx) => {
        await tx
          .insert(moduleSwitch)
          .values({ moduleId, enabled, changedBy })
          .onConflictDoUpdate({
            target: moduleSwitch.moduleId,
            set: { enabled, changedBy, changedAt: new Date() },
          });
        await ctx.events.emit('settings.module.switched@1', {
          module: moduleId,
          enabled,
          actorId: changedBy,
        });
      });
      generation += 1;
      cached = undefined;
      return ctx.modules.state(moduleId);
    },
  };
}
