// The only file other modules may import. brapi.core offers the registry `study.section` (DivPortal ADR-0005,
// section 5): a module adds a section to the study page by contributing an entry, and its `ui/index.ts` exports the
// component under the entry's `component` name. The component receives `UiSectionProps<StudyContext>`.
//
// It also offers a public service (DivPortal ADR-0009, section 1): `ctx.deps['brapi.core'].explore` gives the trials
// with their studies, and a study's name, location and seasons. It checks no permission; the calling route does.
import type { ExploreService } from './service/explore.ts';

export {
  STUDY_SECTION_REGISTRY,
  studySectionSchema,
  type StudySectionEntry,
} from './service/sections.ts';
export type { StudyContext } from './ui/study-context.ts';
export type { ExploreService, StudySummary, TrialSummary } from './service/explore.ts';

// Lets `ctx.deps['brapi.core']` be typed in modules that depend on this one.
declare module '@divportal/kernel' {
  interface ModuleServices {
    'brapi.core': { explore: ExploreService };
  }
}
