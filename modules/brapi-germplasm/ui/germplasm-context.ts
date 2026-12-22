// What a section of the germplasm page receives (registry `germplasm.section`, DivPortal ADR-0006, section 5): the
// germplasm it is drawn for. The PUI may be missing; a section that needs a stable key must handle `null`.
export interface GermplasmContext {
  germplasmDbId: string;
  germplasmPUI: string | null;
  germplasmName: string | null;
}

/**
 * The page that resolves a PUI to its germplasm on this server (ADR-0006, section 6): the PUI goes in the query, since
 * it is a URI with `/`, `:`, `?` and `#`. Build the link with the shell's `href()`.
 */
export const germplasmPuiPath = (pui: string) => `/germplasm/pui?id=${encodeURIComponent(pui)}`;
