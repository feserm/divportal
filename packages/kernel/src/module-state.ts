// The state of every loaded module (DivPortal ADR-0003, sections 4 and 6): `on`, `off` by the operator's
// switch, or `unavailable` because a required BrAPI call is missing, the capabilities are not known yet,
// or a required dependency is not on. A pure function of the profile, the switch and the capability
// snapshot; `ctx.modules` and the server's module gate ask it.
import type { BrapiCall } from '@divportal/contracts/brapi';
import { z } from 'zod';
import { missingCalls, type CapabilitiesApi, type CapabilitySnapshot } from './capabilities.ts';
import { KernelStartupError } from './errors.ts';
import type { ResolvedModule } from './resolve.ts';

export const MODULE_SWITCH_REGISTRY = 'kernel.moduleSwitch';

/** Where the operator's switch is stored (`core.settings`). A module without an entry is switched on. */
export interface ModuleSwitchStore {
  read(): Promise<ReadonlyMap<string, boolean>>;
}

export const moduleSwitchEntrySchema = z.strictObject({
  read: z.custom<ModuleSwitchStore['read']>(
    (value) => typeof value === 'function',
    'expected a function',
  ),
});

export type ModuleStateName = 'on' | 'off' | 'unavailable';

export type ModuleStateReason =
  /** A required call the server does not offer. */
  | { kind: 'missing-call'; call: BrapiCall }
  /** No capability source has answered yet, and the module requires calls. */
  | { kind: 'capabilities-unknown' }
  /** A required dependency that is not on. */
  | { kind: 'dependency'; module: string; state: Exclude<ModuleStateName, 'on'> };

export interface ModuleStateView {
  id: string;
  displayName: string;
  kind: 'core' | 'optional';
  state: ModuleStateName;
  /** Whether the operator may switch it: not a core module, and no other loaded module requires it. */
  switchable: boolean;
  /** The operator's switch as it counts: always `true` for a module that cannot be switched. */
  enabled: boolean;
  /** A stored "off" that is ignored because the module cannot be switched (for example after a profile change). */
  switchIgnored: boolean;
  /** Why it is not on; for a module that is off, also what would keep it from being on. */
  reasons: ModuleStateReason[];
  /** Optional calls the server does not offer: the widgets that declare them are hidden. */
  missingOptional: BrapiCall[];
}

/** What `ctx.modules` is. */
export interface ModulesApi {
  /** Every loaded module, dependencies first. */
  states(): Promise<ModuleStateView[]>;
  /** One loaded module; throws for an id that is not loaded. */
  state(id: string): Promise<ModuleStateView>;
  isOn(id: string): Promise<boolean>;
}

const isCore = (id: string) => id.startsWith('core.');

/** The modules the operator may switch: not core, and required by no other loaded module. */
export function switchableModules(modules: readonly ResolvedModule[]): Set<string> {
  const required = new Set(modules.flatMap((module) => module.dependsOn));
  return new Set(
    modules.map((module) => module.id).filter((id) => !isCore(id) && !required.has(id)),
  );
}

/** Works out the state of every module, in profile order (dependencies first, so a state propagates down). */
export function computeModuleStates(
  modules: readonly ResolvedModule[],
  switches: ReadonlyMap<string, boolean>,
  snapshot: CapabilitySnapshot | undefined,
): ModuleStateView[] {
  const switchable = switchableModules(modules);
  const byId = new Map<string, ModuleStateView>();
  for (const module of modules) {
    const brapi = module.manifest.brapi;
    const stored = switches.get(module.id);
    const canSwitch = switchable.has(module.id);
    const enabled = canSwitch ? stored !== false : true;
    const reasons: ModuleStateReason[] = [];

    if (brapi?.requires?.length) {
      if (snapshot === undefined) reasons.push({ kind: 'capabilities-unknown' });
      else
        for (const call of missingCalls(snapshot, brapi.requires))
          reasons.push({ kind: 'missing-call', call });
    }
    for (const dependency of module.dependsOn) {
      const other = byId.get(dependency);
      if (other && other.state !== 'on')
        reasons.push({ kind: 'dependency', module: dependency, state: other.state });
    }

    const view: ModuleStateView = {
      id: module.id,
      displayName: module.manifest.displayName ?? module.id,
      kind: isCore(module.id) ? 'core' : 'optional',
      state: !enabled ? 'off' : reasons.length > 0 ? 'unavailable' : 'on',
      switchable: canSwitch,
      enabled,
      switchIgnored: !canSwitch && stored === false,
      reasons,
      missingOptional: missingCalls(snapshot, brapi?.optional),
    };
    byId.set(module.id, view);
  }
  return [...byId.values()];
}

export interface ModuleStatesOptions {
  modules: readonly ResolvedModule[];
  capabilities: CapabilitiesApi;
  /** The switch store, once the module that provides it has built its services. */
  switches: () => ModuleSwitchStore | undefined;
}

const NONE: ReadonlyMap<string, boolean> = new Map();

export function createModuleStates(options: ModuleStatesOptions): ModulesApi {
  const ids = new Set(options.modules.map((module) => module.id));
  async function states(): Promise<ModuleStateView[]> {
    const [switches, snapshot] = await Promise.all([
      options.switches()?.read() ?? Promise.resolve(NONE),
      options.capabilities.snapshot(),
    ]);
    return computeModuleStates(options.modules, switches, snapshot);
  }
  async function state(id: string): Promise<ModuleStateView> {
    if (!ids.has(id))
      throw new KernelStartupError(`Unknown module "${id}":`, ['it is not in the profile']);
    return (await states()).find((view) => view.id === id)!;
  }
  return {
    states,
    state,
    async isOn(id) {
      return (await state(id)).state === 'on';
    },
  };
}
