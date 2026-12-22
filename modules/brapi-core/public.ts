// The only file other modules may import. brapi.core offers the registry `study.section` (DivPortal ADR-0005,
// section 5): a module adds a section to the study page by contributing an entry, and its `ui/index.ts` exports the
// component under the entry's `component` name. The component receives `UiSectionProps<StudyContext>`.
export {
  STUDY_SECTION_REGISTRY,
  studySectionSchema,
  type StudySectionEntry,
} from './service/sections.ts';
export type { StudyContext } from './ui/study-context.ts';
