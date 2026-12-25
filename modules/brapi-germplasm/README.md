# brapi.germplasm

The germplasm of the BrAPI server: a search sent to the server and paged by it; the germplasm page with its MCPD passport, the studies it was observed in, and the registry `germplasm.section`; and the section "Germplasm in this study" on brapi.core's study page. Design and decisions: [DivPortal ADR-0006](../../docs/adr/0006-brapi-germplasm.md).

Status: M4 complete.

## Manifest

| Part           | Value                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id             | `brapi.germplasm`                                                                                                                                                                                                                                                                                                                          |
| tables         | none: everything it shows is read through `brapi.client`, whose cache keeps it                                                                                                                                                                                                                                                             |
| dependencies   | `brapi.client` (every BrAPI read), `core.authz` (permission checks); optional: `core.ui-shell` (the pages), `brapi.core` (the study section, and links to study pages)                                                                                                                                                                     |
| BrAPI calls    | requires `GET germplasm`; four optional calls ([below](#brapi-calls))                                                                                                                                                                                                                                                                      |
| permissions    | `brapi.germplasm.read` (search germplasm and see its passport); the role `user` holds it by default (`authz.defaultRole`), Admin holds every permission                                                                                                                                                                                    |
| settings       | none                                                                                                                                                                                                                                                                                                                                       |
| routes         | `GET /germplasm` (the search), `GET /germplasm/by-pui` (the germplasm with one PUI), `GET /germplasm/{germplasmDbId}` (the page, with its sections), `…/mcpd`, `…/studies`, `GET /studies/{studyDbId}/germplasm`; all `brapi.germplasm.read`                                                                                               |
| registries     | declares `germplasm.section` ([below](#the-registry-germplasmsection)); contributes `ui.routes`, `ui.nav` (Germplasm in the section Explore), `ui.widget` (the start page's tile "Find germplasm": a search box that opens the search page, no BrAPI read; default at 6,3, 6×2), `authz.defaultRole`, `germplasm.section`, `study.section` |
| UI             | pages `/germplasm`, `/germplasm/:germplasmDbId`, `/germplasm/pui?id=` (a link by PUI); widgets `brapi-germplasm-passport`, `brapi-germplasm-studies`, `brapi-germplasm-in-study`                                                                                                                                                           |
| jobs, events   | none                                                                                                                                                                                                                                                                                                                                       |
| public service | `ctx.deps['brapi.germplasm']?.puis.of(germplasmDbIds)`: the PUIs of many germplasm, one `POST search/germplasm` per 1,000, `undefined` without that call; it checks no permission (ADR-0009, section 1). `public.ts` also exports the permission's and the registry's names, `GermplasmContext` and `germplasmPuiPath(pui)`                |

## BrAPI calls

| Call                                 | Kind     | Without it                                                                               |
| ------------------------------------ | -------- | ---------------------------------------------------------------------------------------- |
| `GET germplasm`                      | required | the module is unavailable                                                                |
| `POST search/germplasm`              | optional | the search uses `GET germplasm` with one value per filter; the list field is not offered |
| `GET germplasm/{germplasmDbId}`      | optional | the germplasm page reads it through `GET germplasm?germplasmDbId=`                       |
| `GET germplasm/{germplasmDbId}/mcpd` | optional | the page's passport section hides                                                        |
| `GET observationunits`               | optional | the page's studies section, and the study page's "Germplasm in this study", hide         |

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

## The germplasm page

`/germplasm/:germplasmDbId` shows the germplasm's core fields (names, taxon, PUI with a copy button, synonyms, donors, storage, pedigree, documentation), its origin on an OpenStreetMap map ([ADR-0007](../../docs/adr/0007-osm-maps.md)) when `germplasmOrigin` has coordinates (a `Point`, or a `Polygon`'s mean), and below them the sections of `germplasm.section` (ADR-0006, section 3). On a cold cache it costs one call (the single-item call when offered, else the filtered list), then each section's own reads.

- **The PUI** is shown and copied with the browser's clipboard API; where the browser refuses, the field is selected and the page says to press Ctrl+C. A germplasm without a PUI says so and has no copy button.
- **The passport** (MCPD) lists only the fields the server fills, escaped. A field becomes a link only when it is an `http(s)` address or a DOI (`doi:10.…` or `10.…`, as `https://doi.org/…`); anything else, a `javascript:` address included, stays text. The remarks are text, never Markdown. Its collecting site goes on the map when its decimal degrees are in range.
- **The studies** come from the germplasm's observation units (at most 5 pages of 1,000), deduplicated by `studyDbId`, with their names from the units; one call per page, never one per study. They link to brapi.core's study page when brapi.core is on.
- **A link by PUI** (`/germplasm/pui?id=<encoded PUI>`, built with `germplasmPuiPath`) opens the page of the one germplasm with that PUI, lists them when the server repeats it, and says so when there is none. Collections (M7) and analysis results (M9) link this way.

## The registry `germplasm.section`

The same entries as brapi.core's `study.section` (`id`, `order`, `label`, `permission`, `component`, optional `brapi`; the code is shared in `@divportal/contracts/sections`). The component receives `UiSectionProps<GermplasmContext>`: the germplasm's DbId, PUI and name. brapi.germplasm's own sections take the orders 10 (passport) and 20 (studies). brapi.phenotyping adds "Observations of this germplasm" at 30.

## Tests

- `service/search.test.ts`: the form as BrAPI filters, which values count as PUIs, when only `POST search/germplasm` will do, and the scientific name from either form of `species`, with known answers.
- `service/units.test.ts`: the studies and the germplasm of a list of units, deduplicated, with known answers.
- `ui/ui.test.ts`: the two halves of the pages agree, each behind the declared permission; every text in English and German.
- `apps/server/src/brapi-germplasm-routes.test.ts`: the search and the page against `minimal` and `mira-0.6.0` (contract), exact matching, server paging, the `GET` fallback and its 422 for a list, the link by PUI (encoded, repeated, unknown), the passport's safe links, the studies with and without brapi.core, the study section, 403 and 401 on every route, 422 for invalid input, `GET germplasm` switched off makes the module disappear, each optional call switched off hides only its section, busy and failing servers.
- E2E (`apps/web/e2e/brapi-server.spec.ts`, stack `brapi`): search an accession, open its passport, jump to a study it was grown in, with the fixture section `test.germplasm-section`; smoke (`apps/web/e2e/smoke/germplasm.spec.ts`): the same against the BrAPI test server, nightly.
