// The PUIs of germplasm, for selection (DivPortal ADR-0009, section 7): `germplasmPUI` is the stable key of anything
// that leaves the BrAPI server (CLAUDE.md, BrAPI rule 7). They come from brapi.germplasm's public service, one cached
// search per 1,000 germplasm, while it is on; without it, or without the search, an item keeps `germplasmPUI`
// undefined ("could not be asked"), and `null` means the germplasm has none.

/** At most this many germplasm are selected at once (ADR-0009, section 7), and `keys=all` answers at most this many. */
export const MAX_SELECTION = 5000;

export type PuiLookup = (
  germplasmDbIds: readonly string[],
) => Promise<Map<string, string | null> | undefined>;
export type PuiReader = () => Promise<PuiLookup | null>;

/** `items` with `germplasmPUI` where it could be asked; the order is kept. */
export async function withPuis<Item extends { germplasmDbId: string | null }>(
  read: PuiReader,
  items: readonly Item[],
): Promise<(Item & { germplasmPUI?: string | null })[]> {
  const ids = [
    ...new Set(items.flatMap((item) => (item.germplasmDbId ? [item.germplasmDbId] : []))),
  ];
  const lookup = ids.length > 0 ? await read() : null;
  const puis = lookup ? await lookup(ids) : undefined;
  if (!puis) return [...items];
  return items.map((item) =>
    item.germplasmDbId ? { ...item, germplasmPUI: puis.get(item.germplasmDbId) ?? null } : item,
  );
}
