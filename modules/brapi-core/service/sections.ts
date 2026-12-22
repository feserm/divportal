// The registry `study.section` (DivPortal ADR-0005, section 5): later modules add sections to the study page without
// editing it. The server half decides which sections a caller sees; the browser half draws each by its component
// name, a widget the contributing module's `ui/index.ts` exports.
import { brapiCallSchema, type BrapiCall } from '@divportal/contracts/brapi';
import type { Actor } from '@divportal/contracts';
import type { AuthzService } from '@divportal/core-authz/public';
import type {
  CapabilitiesApi,
  ModulesApi,
  RegisteredPermission,
  RegistryEntry,
} from '@divportal/kernel';
import { z } from 'zod';

export const STUDY_SECTION_REGISTRY = 'study.section';

export const studySectionSchema = z.strictObject({
  /** Unique: `<module id>.<name>` (`brapi.phenotyping.results`). */
  id: z.string().regex(/^[a-z][a-z0-9.-]*$/, 'a lower-case id such as "brapi.core.variables"'),
  /** Position on the page; brapi.core's own sections take 10 and 20. */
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

export type StudySectionEntry = z.input<typeof studySectionSchema>;
type StudySection = z.output<typeof studySectionSchema>;

/** What the page receives for each section. */
export interface SectionView {
  id: string;
  label: string;
  component: string;
}

/**
 * The entries, checked once at start-up: a duplicate id, or a permission that the contributing module does not
 * declare, stops the start.
 */
export function checkSections(
  entries: readonly RegistryEntry[],
  permissions: readonly RegisteredPermission[],
): void {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const { module, value } of entries) {
    const section = value as StudySection;
    if (seen.has(section.id)) problems.push(`study.section "${section.id}" is contributed twice`);
    seen.add(section.id);
    if (!permissions.some((p) => p.id === section.permission && p.module === module))
      problems.push(
        `study.section "${section.id}": permission "${section.permission}" is not declared by ${module}`,
      );
  }
  if (problems.length > 0) throw new Error(`brapi.core: ${problems.join('; ')}`);
}

/** The sections `actor` sees, in order: their module is on, the permission is held, every call is offered. */
export async function visibleSections(
  actor: Actor,
  deps: {
    entries: readonly RegistryEntry[];
    modules: Pick<ModulesApi, 'isOn'>;
    capabilities: Pick<CapabilitiesApi, 'offers'>;
    authz: Pick<AuthzService, 'can'>;
  },
): Promise<SectionView[]> {
  const visible: (StudySection & { module: string })[] = [];
  for (const { module, value } of deps.entries) {
    const section = value as StudySection;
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
