---
'divportal': minor
---

Search germplasm: Explore has a new entry, Germplasm, that finds accessions on the BrAPI server by name, accession number or PUI, or lists them by genus, species and crop, with the PUI, scientific name, crop, origin and institute of each. The search runs on the BrAPI server and is paged by it, so it works for genebanks with hundreds of thousands of accessions. BrAPI matches names exactly, so the page says that upper and lower case count and that part of a name finds nothing; where the server allows it, several names or numbers can be pasted at once, one per line. Every signed-in user may search (the new permission `brapi.germplasm.read`, held by the role User). A busy, slow or unreachable BrAPI server is shown as a message with "Try again".
