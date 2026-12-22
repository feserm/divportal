// The only file other modules may import. brapi.germplasm searches the germplasm of the BrAPI server and shows one
// germplasm with its passport (DivPortal ADR-0006). A module adds a section to the germplasm page by contributing an
// entry to the registry `germplasm.section` (the shape of `@divportal/contracts/sections`) and exporting the component
// under the entry's `component` name from its `ui/index.ts`; the component receives `UiSectionProps<GermplasmContext>`.
// Link to a germplasm by its PUI with `germplasmPuiPath(pui)` (ADR-0006, section 6).
export { PERMISSION_READ as GERMPLASM_READ_PERMISSION } from './service/search.ts';
export { GERMPLASM_SECTION_REGISTRY } from './module.ts';
export { germplasmPuiPath, type GermplasmContext } from './ui/germplasm-context.ts';
