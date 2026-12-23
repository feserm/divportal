// Germplasm as brapi.germplasm shows it (DivPortal ADR-0006, sections 2 and 3): parsed leniently from the BrAPI
// server (a field of the wrong type counts as missing, never fails the page), and reduced to what a row of the search
// shows. Every string stays the server's, to be rendered escaped.
import { z } from 'zod';

/** A string field: missing, `null` or not a string all count as `null`; an empty string too. */
export const text = z
  .string()
  .nullish()
  .catch(null)
  .transform((value) => (value ? value : null));

export const germplasmSchema = z.object({
  germplasmDbId: z.string().min(1),
  germplasmName: text,
  germplasmPUI: text,
  accessionNumber: text,
  defaultDisplayName: text,
  genus: text,
  species: text,
  subtaxa: text,
  commonCropName: text,
  countryOfOriginCode: text,
  instituteCode: text,
});

export type Germplasm = z.output<typeof germplasmSchema>;

/** One row of the search's table. */
export interface GermplasmRow {
  germplasmDbId: string;
  germplasmName: string | null;
  accessionNumber: string | null;
  germplasmPUI: string | null;
  scientificName: string | null;
  commonCropName: string | null;
  countryOfOriginCode: string | null;
  instituteCode: string | null;
}

/** Joins two parts of a name, unless the second already starts with the first (`Zea` + `Zea mays`). */
function extend(base: string | null, part: string | null): string | null {
  if (!part) return base;
  if (!base) return part;
  return part.startsWith(`${base} `) ? part : `${base} ${part}`;
}

/**
 * The scientific name from genus, species and subtaxa. BrAPI 2.1 (and MCPD) want the specific epithet in `species`
 * (`mays`); some servers give the binomial (`Zea mays`, MIRA 0.6.0). A part that already starts with the name so far
 * is taken whole, so neither form repeats the genus (maintainer's answer 3). Nothing else is corrected.
 */
export function scientificName(
  genus: string | null,
  species: string | null,
  subtaxa: string | null,
): string | null {
  return extend(extend(genus, species), subtaxa);
}

/** A row of the search, or `undefined` for an object that is not germplasm (no DbId). */
export function rowOf(raw: unknown): GermplasmRow | undefined {
  const parsed = germplasmSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const g = parsed.data;
  return {
    germplasmDbId: g.germplasmDbId,
    germplasmName: g.germplasmName ?? g.defaultDisplayName,
    accessionNumber: g.accessionNumber,
    germplasmPUI: g.germplasmPUI,
    scientificName: scientificName(g.genus, g.species, g.subtaxa),
    commonCropName: g.commonCropName,
    countryOfOriginCode: g.countryOfOriginCode,
    instituteCode: g.instituteCode,
  };
}
