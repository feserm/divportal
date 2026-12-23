// The registry `study.section` (DivPortal ADR-0005, section 5): later modules add sections to the study page without
// editing it. The entry schema and the server half (which sections a caller sees) are shared with other pages that
// have sections, in `@divportal/contracts/sections` (ADR-0006, section 5); the names here stay brapi.core's public API.
import {
  pageSectionSchema,
  type PageSectionEntry,
  type SectionView,
} from '@divportal/contracts/sections';

export { checkSections, visibleSections } from '@divportal/contracts/sections';
export type { SectionView };

export const STUDY_SECTION_REGISTRY = 'study.section';

export const studySectionSchema = pageSectionSchema;

export type StudySectionEntry = PageSectionEntry;
