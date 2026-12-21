// Capability gating of the shell's registries (DivPortal ADR-0003, section 5): an entry is shown only when
// the module that contributed it is on, and a widget only when the server also offers the optional calls
// it declares. Asked once per request; the kernel caches what it reads.
import { missingCalls, type BrapiCall, type ModuleContext } from '@divportal/kernel';

/** Whether an entry of `module` that needs `calls` may be shown now. */
export type Shown = (module: string, calls?: readonly BrapiCall[]) => boolean;

export async function shownNow(
  ctx: Pick<ModuleContext, 'modules' | 'capabilities'>,
): Promise<Shown> {
  const [states, snapshot] = await Promise.all([ctx.modules.states(), ctx.capabilities.snapshot()]);
  const on = new Set(states.filter((view) => view.state === 'on').map((view) => view.id));
  return (module, calls) => on.has(module) && missingCalls(snapshot, calls).length === 0;
}

/** The module that contributed each entry of a registry, by the entry object itself. */
export function contributors<T>(
  ctx: Pick<ModuleContext, 'registryEntries'>,
  registry: string,
): { entries: T[]; moduleOf: (entry: T) => string } {
  const pairs = ctx.registryEntries(registry);
  const owner = new Map(pairs.map((pair) => [pair.value as T, pair.module]));
  return { entries: pairs.map((pair) => pair.value as T), moduleOf: (entry) => owner.get(entry)! };
}
