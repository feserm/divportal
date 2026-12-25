// The only file other modules may import (CLAUDE.md, module rule 1). Its permission is public so that a fixture module
// or a later module can name it. A module adds a section to the variable page by contributing an entry to the registry
// `variable.section` (the shape of `@divportal/contracts/sections`) and exporting the component under the entry's
// `component` name from its `ui/index.ts`; the component receives `UiSectionProps<VariableContext>`.
export { PERMISSION_READ } from './service/calls.ts';
export { VARIABLE_SECTION_REGISTRY } from './module.ts';
export type { VariableContext } from './ui/variable-context.ts';
