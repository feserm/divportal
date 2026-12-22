// Sections of a page that other modules contribute through a registry: the study page's `study.section`
// (DivPortal ADR-0005, section 5) and the germplasm page's `germplasm.section` (ADR-0006, section 5). The registry's
// owner validates the entries at start-up and, per request, keeps those the caller sees. The browser half draws each
// by its component name, a widget the contributing module's `ui/index.ts` exports, with `UiSectionProps<Context>`.
//
// The types here are structural, so contracts needs neither the kernel nor core.authz.
import { z } from '@hono/zod-openapi';
import type { Actor } from './actor.ts';
import { brapiCallSchema, type BrapiCall } from './brapi.ts';

export const pageSectionSchema = z.strictObject({
  /** Unique within the registry: `<module id>.<name>` (`brapi.phenotyping.results`). */
  id: z.string().regex(/^[a-z][a-z0-9.-]*$/, 'a lower-case id such as "brapi.core.variables"'),
  /** Position on the page; the owner's own sections take 10, 20, … . */
  order: z.number().int().default(100),
  /** Message key of the section's heading, in the contributing module's catalogue. */
  label: z.string().min(1).max(100),
  /** A permission the contributing module declares; the section is left out for a caller without it. */
  permission: z.string().min(1),
  /** The component's name in the contributing module's `ui/index.ts` `widgets`. */
  component: z.string().min(1).max(100),
  /** Optional BrAPI calls the section needs; the kernel checks they are in the module's `brapi.optional`. */
  brapi: z.array(brapiCallSchema).optional(),
});

/** An entry as a module contributes it. */
export type PageSectionEntry = z.input<typeof pageSectionSchema>;
type PageSection = z.output<typeof pageSectionSchema>;

/** What the page receives for each section it may show. */
export interface SectionView {
  id: string;
  label: string;
  component: string;
}

/** A registry entry with the module that contributed it (`ctx.registryEntries(name)`). */
interface ContributedEntry {
  module: string;
  value: unknown;
}

/**
 * The entries of `registry`, checked once at start-up: a duplicate id, or a permission that the contributing module
 * does not declare, stops the start.
 */
export function checkSections(
  registry: string,
  entries: readonly ContributedEntry[],
  permissions: readonly { id: string; module: string }[],
): void {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const { module, value } of entries) {
    const section = value as PageSection;
    if (seen.has(section.id)) problems.push(`${registry} "${section.id}" is contributed twice`);
    seen.add(section.id);
    if (!permissions.some((p) => p.id === section.permission && p.module === module))
      problems.push(
        `${registry} "${section.id}": permission "${section.permission}" is not declared by ${module}`,
      );
  }
  if (problems.length > 0) throw new Error(problems.join('; '));
}

/** The sections `actor` sees, in order: their module is on, the permission is held, every call is offered. */
export async function visibleSections(
  actor: Actor,
  deps: {
    entries: readonly ContributedEntry[];
    modules: { isOn(module: string): Promise<boolean> };
    capabilities: { offers(call: BrapiCall): Promise<boolean> };
    authz: { can(actor: Actor, permission: string): Promise<boolean> };
  },
): Promise<SectionView[]> {
  const visible: (PageSection & { module: string })[] = [];
  for (const { module, value } of deps.entries) {
    const section = value as PageSection;
    if (!(await deps.modules.isOn(module))) continue;
    if (!(await deps.authz.can(actor, section.permission))) continue;
    const calls: BrapiCall[] = section.brapi ?? [];
    const offered = await Promise.all(calls.map((call) => deps.capabilities.offers(call)));
    if (offered.includes(false)) continue;
    visible.push({ ...section, module });
  }
  visible.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return visible.map(({ id, label, component }) => ({ id, label, component }));
}
