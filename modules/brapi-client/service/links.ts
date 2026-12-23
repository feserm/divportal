// Which values from the BrAPI server may become links (DivPortal ADR-0006, section 3; shared since ADR-0009): an `http`
// or `https` address, or a DOI in a known form (`doi:10.…/…`, `10.…/…`), which leads to `https://doi.org/`. Anything
// else, `javascript:`, `data:`, URNs, CURIEs such as `TO:0000207` and plain codes included, stays text.
const DOI = /^(?:doi:)?(10\.\d{4,9}\/\S+)$/i;

export function linkOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const doi = DOI.exec(trimmed)?.[1];
  if (doi) return new URL(`https://doi.org/${encodeURI(doi)}`).href;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
