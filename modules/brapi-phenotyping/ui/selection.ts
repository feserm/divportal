// brapi.phenotyping's part of the selection (DivPortal ADR-0009, section 7): germplasm from its tables, with where they
// were selected. The model and the bar are ui-kit's; the selection is the tab's, shared by every page.
import type { SelectedGermplasm, SelectionSource } from '@divportal/ui-kit';

/** A germplasm as the views answer it; `germplasmPUI` is undefined when it could not be asked. */
export interface Selectable {
  germplasmDbId: string | null;
  germplasmName: string | null;
  germplasmPUI?: string | null;
}

/** The selection's item for a germplasm, or `null` for a row without one (a unit without germplasm). */
export function itemOf(row: Selectable, source: SelectionSource): SelectedGermplasm | null {
  if (!row.germplasmDbId) return null;
  return {
    germplasmPUI: row.germplasmPUI ?? null,
    germplasmDbId: row.germplasmDbId,
    germplasmName: row.germplasmName,
    source,
  };
}

/** The DbIds and PUIs of `items`, to tell a row whether it is selected. */
export function selectedSets(items: readonly SelectedGermplasm[]) {
  return {
    dbIds: new Set(items.map((item) => item.germplasmDbId)),
    puis: new Set(items.flatMap((item) => (item.germplasmPUI ? [item.germplasmPUI] : []))),
  };
}

export const isSelected = (sets: ReturnType<typeof selectedSets>, row: Selectable): boolean =>
  (row.germplasmPUI ? sets.puis.has(row.germplasmPUI) : false) ||
  (row.germplasmDbId !== null && sets.dbIds.has(row.germplasmDbId));
