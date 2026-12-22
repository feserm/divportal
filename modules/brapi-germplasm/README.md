# brapi.germplasm

The germplasm of the BrAPI server: a search sent to the server and paged by it, and (with M4's second part) the germplasm page with its MCPD passport, the studies it was observed in, and the registry `germplasm.section`. Design and decisions: [DivPortal ADR-0006](../../docs/adr/0006-brapi-germplasm.md).

Status: M4, first part: the module, the search and its routes. The germplasm page follows.

## Manifest

| Part           | Value                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id             | `brapi.germplasm`                                                                                                                                       |
| tables         | none: everything it shows is read through `brapi.client`, whose cache keeps it                                                                          |
| dependencies   | `brapi.client` (every BrAPI read), `core.authz` (permission checks); `core.ui-shell` optional (the pages)                                               |
| BrAPI calls    | requires `GET germplasm`; four optional calls ([below](#brapi-calls))                                                                                   |
| permissions    | `brapi.germplasm.read` (search germplasm and see its passport); the role `user` holds it by default (`authz.defaultRole`), Admin holds every permission |
| settings       | none                                                                                                                                                    |
| routes         | `GET /germplasm` (the search), `GET /germplasm/by-pui` (the germplasm with one PUI); both `brapi.germplasm.read`                                        |
| registries     | contributes `ui.routes`, `ui.nav` (Germplasm in the section Explore), `authz.defaultRole`                                                               |
| UI             | page `/germplasm`                                                                                                                                       |
| jobs, events   | none                                                                                                                                                    |
| public service | none; `public.ts` exports the permission's name                                                                                                         |

## BrAPI calls

| Call                                 | Kind     | Without it                                                                               |
| ------------------------------------ | -------- | ---------------------------------------------------------------------------------------- |
| `GET germplasm`                      | required | the module is unavailable                                                                |
| `POST search/germplasm`              | optional | the search uses `GET germplasm` with one value per filter; the list field is not offered |
| `GET germplasm/{germplasmDbId}`      | optional | the germplasm page reads it through `GET germplasm?germplasmDbId=` (second part)         |
| `GET germplasm/{germplasmDbId}/mcpd` | optional | the page's passport section hides (second part)                                          |
| `GET observationunits`               | optional | the page's studies section hides (second part)                                           |

## The search

Every search goes to the BrAPI server and is paged by it; the module never reads the whole germplasm list (ADR-0006, section 2). BrAPI 2.1 filters match exactly, so the page says so: upper and lower case and spaces count, and part of a name finds nothing.

| Field                         | Sent as                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, accession number or PUI | a PUI (`https://…`, `doi:`, `urn:`, a bare DOI) as `germplasmPUIs`; anything else twice, as `germplasmNames` and as `accessionNumbers`, merged |
| A list, one per line          | the same, with every value at once (at most 100; only with `POST search/germplasm`)                                                            |
| Genus, species, crop          | `genus`, `species`, `commonCropNames`; they narrow the fields above, or list everything that matches, paged by the server                      |

- A lookup (name, number, PUI or list) reads one page of at most 100 per search and merges them by DbId; more than 100 for one search says "refine the search".
- Browsing passes `page` and `pageSize` (at most 100) to BrAPI. When the server gives no `totalCount`, the page shows "Page N" with Previous and Next.
- No facets, no counts per value and no sorting: BrAPI gives none, and the whole list is never read.
- Origin is shown in the table (`countryOfOriginCode`) but cannot be searched: BrAPI 2.1 has no filter for it (maintainer's answer 2; backlog).
- A species written as the binomial (`Zea mays`, MIRA 0.6.0) is shown without repeating the genus; the species filter is sent exactly as typed.

`GET /germplasm/by-pui?pui=` answers the germplasm with exactly that PUI: none, one, or several where a server repeats PUIs. It is the way collections (M7) and analysis results (M9) link to germplasm.

Errors (ADR-0006, section 9): a busy BrAPI server is `503` with `Retry-After` (problem `brapi-busy`), a failing or slow one `502` (`brapi-unavailable`), a list of values on a server without `POST search/germplasm` `422` (`search-not-supported`). The page shows each as a message inside the shell, never the error page and never the server's answer.

## Tests

- `service/search.test.ts`: the form as BrAPI filters, which values count as PUIs, when only `POST search/germplasm` will do, and the scientific name from either form of `species`, with known answers.
- `ui/ui.test.ts`: the two halves of the pages agree, each behind the declared permission; every text in English and German.
- `apps/server/src/brapi-germplasm-routes.test.ts`: the search against `minimal` and `mira-0.6.0` (contract), exact matching, server paging, the `GET` fallback and its 422 for a list, the link by PUI (encoded, repeated, unknown), 403 and 401 on every route, 422 for invalid input, `GET germplasm` switched off makes the module disappear, busy and failing servers.
