// The only file other modules may import. brapi.germplasm searches the germplasm of the BrAPI server and shows one
// germplasm with its passport (DivPortal ADR-0006). A module adds a section to the germplasm page by contributing an
// entry to the registry `germplasm.section` (the shape of `@divportal/contracts/sections`) and exporting the component
// under the entry's `component` name from its `ui/index.ts`; the component receives `UiSectionProps<GermplasmContext>`.
// Link to a germplasm by its PUI with `germplasmPuiPath(pui)` (ADR-0006, section 6).
export { PERMISSION_READ as GERMPLASM_READ_PERMISSION } from './service/search.ts';
export { GERMPLASM_SECTION_REGISTRY } from './module.ts';
export { germplasmPuiPath, type GermplasmContext } from './ui/germplasm-context.ts';

/**
 * brapi.germplasm's public service (DivPortal ADR-0009, section 1): `ctx.deps['brapi.germplasm']?.puis.of(dbIds)`
 * gives the PUIs of many germplasm in one `POST search/germplasm` per 1,000 (`null` for a germplasm without one), or
 * `undefined` when the server does not offer that search. It checks no permission; the calling route does. A failure
 * is a `BrapiError`.
 */
export interface GermplasmPuis {
  of(germplasmDbIds: readonly string[]): Promise<Map<string, string | null> | undefined>;
}

// Lets `ctx.deps['brapi.germplasm']` be typed in modules that depend on this one.
declare module '@divportal/kernel' {
  interface ModuleServices {
    'brapi.germplasm': { puis: GermplasmPuis };
  }
}
