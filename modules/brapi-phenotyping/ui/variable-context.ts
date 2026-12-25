// What a section of the variable page receives (registry `variable.section`, DivPortal ADR-0009, section 8): the
// variable it is drawn for.
export interface VariableContext {
  observationVariableDbId: string;
  observationVariableName: string;
}
