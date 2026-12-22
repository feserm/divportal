// What a section of the study page receives (registry `study.section`, DivPortal ADR-0005, section 5): the study it is
// drawn for. A section loads its own data through its module's routes.
export interface StudyContext {
  studyDbId: string;
  studyName: string | null;
  trialDbId: string | null;
  locationDbId: string | null;
}
