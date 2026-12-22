# ADR-0006: `brapi.germplasm`, germplasm search and the germplasm page

- Status: accepted (2026-12-22)
- Date: 2026-12-22
- Milestone: M4

## Context

M4 lets a researcher find an accession and see everything about it: a search by name, accession number, PUI, genus and species, and origin; a germplasm page with the core fields, the MCPD passport and the studies the germplasm was observed in; a registry `germplasm.section` like the study page's; and `germplasmPUI` shown, copyable and used as the key outside the BrAPI server (`docs/implementation.md`, M4; CLAUDE.md, BrAPI rule 7).

M4 repeats the pattern of [ADR-0005](0005-brapi-core.md) (lists, a detail page, a section registry), with one difference: a genebank server can hold hundreds of thousands of accessions, so M3's "read the whole list and filter locally" does not fit. The constraints of ADR-0005 still hold: one shared token and budget (about 50 requests per minute, no user action above 50 calls), code against BrAPI 2.1, every server string untrusted.

### What BrAPI 2.1, MIRA 0.6.0 and the BrAPI test server give

Checked against the vendored specification and, read-only, against MIRA 0.6.0 (the ARC of the recorded set) and `https://test-server.brapi.org/brapi/v2` on 2026-12-22:

- **Filters are exact lists.** `GET germplasm` takes one value each of `germplasmName`, `accessionNumber`, `germplasmPUI`, `genus`, `species`, `commonCropName`, `synonym`, `studyDbId`, … ; `POST search/germplasm` takes lists of the same (`germplasmNames`, `accessionNumbers`, `germplasmPUIs`, `genus`, `species`, `synonyms`, `instituteCodes`, …), ANDed across fields. The specification has **no free-text, prefix or wildcard filter** and **no `sortBy`** for germplasm.
- **Both servers match exactly and case-sensitively.** On MIRA and on the test server, `germplasmName=ZEA 324` (resp. `Tomatillo Fantastico`) finds it; `ZEA`, `zea 324`, `ZEA%` and `Tomatillo` find nothing, by `GET` and by `POST search/germplasm`. Spec and servers agree.
- **There is no origin filter.** Neither `GET germplasm` nor `GermplasmSearchRequest` has `countryOfOriginCode` or anything about `germplasmOrigin`; the MCPD (`countryOfOrigin`, `collectingInfo`) is only readable per germplasm.
- **`POST search/germplasm`** answers `200` synchronously on both servers and honours `page`/`pageSize` in the body, with `totalCount`.
- **MIRA offers** `germplasm`, `germplasm/{germplasmDbId}/mcpd`, `search/germplasm`, `observationunits` (`GET`, and `POST search/observationunits`) and `studies`, but **no** `germplasm/{germplasmDbId}` and no `studies/{studyDbId}`. Its ARC has 11 germplasm (the recording has 10); the MCPD answers for all 11, mostly empty. **6 of 11 have no `germplasmPUI`.** Each germplasm has about 105 observation units across all 7 studies, and the units carry `studyName`, `trialName` and `locationName`.
- **MIRA puts the binomial in `species`** (`"Zea mays"`) and in `subtaxa` (`"Zea mays subsp. mays"`). BrAPI 2.1 (and MCPD 6) define `species` as the lowercase specific epithet (`"mays"`). So `species=mays` finds nothing on MIRA, and `genus` + `species` would read "Zea Zea mays". **This is a disagreement** (question 3).
- **The test server offers** every call above, `germplasm/{germplasmDbId}` and `search/observationunits` included. **Anonymous requests see no germplasm** (`totalCount: 0`), while anonymous studies, locations and units still answer (3 studies, so M3's nightly smoke is unaffected). With its public test tokens (`XXXX`, `YYYY`) it shows 74 and 353 germplasm, most of them sandbox writes: 7 without a name, 54 without a PUI, the PUI `0000000001` on six different germplasm, `countryOfOriginCode` as `USA` and as `United States`. Its seeded `germplasm1`–`3` have full MCPD and one unit each in `study1`.

## Decision

### 1. The module's BrAPI declaration

| Call                                 | Kind     | Used for                                                            | Without it                                                                      |
| ------------------------------------ | -------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `GET germplasm`                      | required | the search (filtered `GET`), the page (filtered by `germplasmDbId`) | the module is unavailable                                                       |
| `POST search/germplasm`              | optional | the search, preferred when offered (several values per field)       | nothing hides: a filtered `GET`; pasting a list of names or numbers is disabled |
| `GET germplasm/{germplasmDbId}`      | optional | the page reads one germplasm                                        | nothing hides: `GET germplasm?germplasmDbId=` instead                           |
| `GET germplasm/{germplasmDbId}/mcpd` | optional | the page's section "Passport (MCPD)"                                | that section hides                                                              |
| `GET observationunits`               | optional | the page's section "Studies" (`observationunits?germplasmDbId=`)    | that section hides                                                              |

- **No `GET studies` and no `search/observationunits`.** The units carry `studyDbId` and `studyName` (and `trialName`, `locationName`) in BrAPI 2.1, on MIRA and on the test server, so the studies section needs no second call. `germplasmDbId` is a single-valued `GET observationunits` filter, which every server that has units offers; the `POST` adds nothing here.
- **`brapi.core` is an optional dependency** (`peerDependencies`, ADR-0003, section 4). The plan keeps M3 and M4 independent, and a server without `studytypes` should still get germplasm. With `brapi.core` on, a study in the "Studies" section links to `/studies/<studyDbId>`; without it, the study is shown as text. `brapi.germplasm` checks `ctx.modules.isOn('brapi.core')` in the section's route.
- **Not declared:** `germplasm/{germplasmDbId}/pedigree` and `/progeny`, `commoncropnames`, `attributes`. Not in M4's scope (backlog).

### 2. Search, not a catalogue

Every search goes to the BrAPI server and is paged **by the server**. `brapi.germplasm` never reads the whole germplasm list.

**The search form** has two modes on one page, `/germplasm`:

| Field                                               | Sent as                                                                                                                                                                | Expected size       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| **"Name, accession number or PUI"** (the quick box) | a value that looks like a PUI (`scheme:` or `doi:`) → `germplasmPUIs`; else **two** searches, `germplasmNames` and `accessionNumbers`, merged and deduplicated by DbId | a few rows          |
| **List** (shown only with `POST search/germplasm`)  | up to 100 names or accession numbers, one per line, as `germplasmNames` / `accessionNumbers`                                                                           | up to a few hundred |
| **Genus**, **species**, **crop** (`commonCropName`) | `genus`, `species`, `commonCropNames`; combinable with each other                                                                                                      | possibly very many  |
| nothing                                             | browse everything, server-paged                                                                                                                                        | everything          |

- **"Search by name" means an exact, case-sensitive match** of the whole name, accession number or PUI, as the specification and both servers do. The form says so ("exact name, as the genebank writes it"). No partial, prefix or case-insensitive match is offered: BrAPI has no filter for it, and emulating it would mean reading the whole list. A local germplasm name index (like M6's phenotype index) could offer it later; that goes to the backlog.
- **Why two searches for the quick box.** BrAPI ANDs across fields, so "name or accession number" cannot be one request. Both are exact, so each answer is small. Each is read as one page of at most 100 rows; if either reports a `totalCount` above 100, the page says "more than 100 matches, refine the search". The cost is 2 calls (1 for a PUI), each cached by `brapi.client`.
- **Genus, species, crop** are free-text inputs, sent exactly as typed (trimmed). Their values are not offered as a dropdown, because listing the values needs the whole list.
- **Origin is not a search filter** (question 2). BrAPI 2.1 has no filter for `countryOfOriginCode`, `germplasmOrigin` or the MCPD's origin, on `GET` or on `POST`. Filtering the results locally would break server paging and counts. Origin is shown instead: a column "origin" in the result table (`countryOfOriginCode`), and the origin and collecting site on the page, with a map (section 3). This changes the plan's "search by … origin": origin search is deferred to a later local index (maintainer's answer 2, backlog).
- **No facets and no counts.** Counts need the whole list (BrAPI rule 6). The search page is a form and a table, not a facet page.
- **Paging** is passed through: `page` and `pageSize` (25 by default, at most 100) go to BrAPI. With a `totalCount`, the table shows "N results" and page numbers. Without one, it shows "page N" and a "Next" button while the page is full; a following empty page says "no more results".
- **No sorting.** The specification has no `sortBy` for germplasm, and sorting one page locally would mislead. The table keeps the server's order and its columns are not sortable.
- **The choice of `POST` or `GET`** is `brapi.client`'s (ADR-0004, section 4). A list of values without `POST search/germplasm` would be `query-not-supported`; the form hides the list field then, and the route answers `422` (`search-not-supported`) if one is sent anyway.
- **One page of a search.** `brapi.client` today always starts reading at page 0. It gains **`searchPage(entity, filter, { page, pageSize })`**: one page of a search (with the `202` poll), and the pagination as the server gives it. This is an addition to `brapi.client`'s public API; `search` and `searchPages` are unchanged.
- **Cost of one search page on a cold cache:** 1 call (1–2 for the quick box; a `202` adds its polls). From cache: 0. Cached answers live `cacheTtlSeconds.germplasm` (default 1 h).

### 3. The germplasm page

`/germplasm/:germplasmDbId` shows, in this order:

| Part                                                                                                                                                                                                                  | Source                                                                    | Calls (cold) |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------ |
| Name, PUI (with "copy"), accession number, default display name, genus/species/subtaxa with authorities, crop, institute, biological status, acquisition date, pedigree, seed source, collection, documentation link  | `germplasm/{germplasmDbId}` when offered, else `germplasm?germplasmDbId=` | 1            |
| Synonyms (name and type), donors (institute code and number, donor PUI), storage types (code and description), taxon ids, external references                                                                         | the same object                                                           | 0            |
| Origin: `countryOfOriginCode`, `germplasmOrigin` (coordinates, uncertainty), on a map                                                                                                                                 | the same object                                                           | 0            |
| Section "Passport (MCPD)": accession names, alternate ids, acquisition, collecting info (site, date, collectors, institutes), donor info, breeding institutes, ancestral data, MLS status, safety duplicates, remarks | `germplasm/{germplasmDbId}/mcpd`                                          | 1            |
| Section "Studies"                                                                                                                                                                                                     | `observationunits?germplasmDbId=` (section 4)                             | 1, at most 5 |
| Sections of other modules                                                                                                                                                                                             | the `germplasm.section` registry (section 5)                              | theirs       |

- **One germplasm by its DbId.** The single-item call when offered, else the list filtered by the DbId: the same rule as the study page. `readOne()` moves from `brapi.core`'s `service/study.ts` into `brapi.client`'s public API (`readOne(client, { one, list, key }, id)`), so both modules use one function. `brapi.core`'s public API is unchanged. No result, or a `404`, is a 404 problem `germplasm-not-found`.
- **The scientific name** is shown as `genus species subtaxa`, each with its authority when given. A `species` that already starts with the genus (MIRA's `Zea mays`) is shown as is, not prefixed again (question 3).
- **The map.** The origin's points come from `germplasmOrigin[].coordinates` (a GeoJSON `Feature` or a bare geometry: `Point` as given, `Polygon` by its outer ring's mean, as in ADR-0005, section 7) and, in the MCPD section, from `collectingInfo.collectingSite.latitudeDecimal`/`longitudeDecimal` (strings in the specification; parsed, range-checked, else "no coordinates"). Drawn with ui-kit's `PlaceMap` on OpenStreetMap's tiles ([ADR-0007](0007-osm-maps.md); this first said the chart adapter's outline, with nothing from a third party). Values are shown as given (MIRA's B73 has a collecting site at longitude +93.7, presumably Iowa with a lost sign; DivPortal does not correct data).
- **The passport hides cleanly.** A `404` from the MCPD call means "no passport for this germplasm" and shows that line, not an error. MIRA answers a mostly empty MCPD; fields without a value are left out, and a passport with no value says "no passport data".
- **Cost of one page on a cold cache:** 1 call for the page, 1 for the passport, 1 for the studies on MIRA: **3 calls**, at most 7. From cache: 0.
- **Untrusted text.** Every string is rendered as escaped Svelte text. MCPD `remarks` and descriptions are plain text in the MCPD and in BrAPI, not Markdown, so nothing goes through `packages/sanitize`; line breaks are kept with `white-space: pre-line`. Remarks are shown as one text, not parsed into `FIELD:value` pairs.
- **Which values become links** (one pure function, unit-tested):
  - an `http:` or `https:` URL (`documentationURL`, a PUI, a donor's `donorAccessionPui`), with `rel="noopener noreferrer nofollow"` and the external-link mark;
  - a DOI in a known form, `doi:10.<registrant>/<suffix>` or a bare `10.<registrant>/<suffix>`, as `https://doi.org/<doi>`;
  - anything else, `javascript:`, `data:`, URNs and plain codes included, is text.

### 4. "Studies it was observed in"

- **Read:** `observationunits?germplasmDbId=<id>` through `brapi.client.pages()`, pages of the client's `pageSize` (1,000), at most **5 pages**. No call per study.
- **Deduplicated by `studyDbId`**, in a pure function (table-driven tests): per study, its name (the first non-empty `studyName` of its units, else none), trial and location names when the units give them, and the number of units of this germplasm. Units without a `studyDbId` are counted as "units outside a study". Sorted by study name, then DbId.
- **Above 5 pages** (5,000 units) the section shows the studies of the units read, says "at least N studies; this germplasm has M units, of which the first 5,000 were read", using `totalCount`. M6's phenotype index is the cheaper source later.
- **Links** go to `/studies/<studyDbId>` (built with `href()`), only while `brapi.core` is on and the DbId passes the shell's path check; otherwise the name is text. The route tells the page which (`linkable`).
- **Names come from the units**, not from `brapi.core`: no second call, and no dependency on `brapi.core`'s service. A study without a `studyName` shows its DbId, marked as such.

### 5. The `germplasm.section` registry

`brapi.germplasm` owns `germplasm.section`, with the same entry shape as `study.section`: `id`, `order`, `label`, `permission`, `component`, optional `brapi`. Its own two sections, "Passport (MCPD)" (order 10, `brapi: [GET germplasm/{germplasmDbId}/mcpd]`) and "Studies" (order 20, `brapi: [GET observationunits]`), are entries of it, so gating an optional call hides its section through the registry, as in M3.

- **Shared, not copied.** The entry schema, `checkSections` and `visibleSections` move from `brapi.core`'s `service/sections.ts` to **`@divportal/contracts/sections`**, parameterised by the registry's name (`pageSectionSchema`, `checkSections(registry, entries, permissions)`, `visibleSections(actor, deps)`). They only need structural types (`isOn`, `offers`, `can`, the registry entries), which contracts can describe without importing the kernel or `core.authz`. `brapi.core` keeps exporting `STUDY_SECTION_REGISTRY`, `studySectionSchema` and `StudySectionEntry` from its `public.ts` (now aliases), so **its public API does not change**, and **the kernel does not change**. `contracts` is copied from Scorpion; the addition is generic and can be offered back.
- **The browser half** stays per page: a short loop that draws each section's heading and `<Widget name={section.component} props={{ context }} />`. It is about ten lines, and a shared component would have to live in the shell.
- **Context type** (`GermplasmContext`, exported from `brapi.germplasm`'s `public.ts`): `{ germplasmDbId: string; germplasmPUI: string | null; germplasmName: string | null }`. The PUI may be missing (6 of 11 on MIRA), so a section that needs a stable key must handle `null`.
- **Tests:** one fixture section from a test module (`test.germplasm-section` in `apps/server/src/testing/gating-fixture.ts`, beside `test.study-section`), with its own permission and an optional call. No feature section beyond M4's own.

### 6. Identifiers

- **The page's URL uses the `germplasmDbId`:** `/germplasm/<germplasmDbId>`, like the study page. It is server-local, but always present and path-safe on both servers (UUIDs on MIRA). A DbId that fails the shell's path check (a `/`, `..`, a control character, over 200 characters) has no page and is listed without a link.
- **A link by PUI resolves:** `/germplasm/pui?id=<url-encoded PUI>`. The PUI is a URI with `/`, `:`, `?` and `#`, so it goes in the query, never in the path. The page asks `GET /api/internal/germplasm/by-pui?pui=` (one search, `germplasmPUIs: [pui]`) and:
  - one match: replaces the address with `/germplasm/<germplasmDbId>`;
  - none: "No germplasm with this PUI on this server" (a collection made on another deployment, or a PUI the server dropped);
  - several (the test server has six germplasm with PUI `0000000001`): a short list to choose from, saying the PUI is not unique on this server.
    This is how collections (M7) and analysis results (M9) link to germplasm: they store the PUI (BrAPI rule 7) and link by it, with the DbId beside it only as a server-local hint.
- **Germplasm without a PUI** show "no PUI" and no copy button. What M7 stores for them (the DbId alone, or refusing them in a collection) is M7's decision; it goes to the backlog as an input for M7's ADR.
- **Copying the PUI** uses `navigator.clipboard.writeText()` on a click. It needs a secure context, which DivPortal has in production (HTTPS) and on `localhost`. Success shows "copied" for 2 s (an `aria-live` status). When the API is missing or the browser refuses (no permission, an insecure origin), the PUI's read-only text field is selected and the status says "Press Ctrl+C (⌘C) to copy". No `document.execCommand('copy')`, no extra permission request. The PUI is also always visible as selectable text.

### 7. A study section "Germplasm in this study"

**In M4, in the second pull request** (maintainer's answer 5). `brapi.germplasm` contributes a `study.section` entry, "Germplasm in this study" (order 30, `brapi: [GET observationunits]`, permission `brapi.germplasm.read`): the distinct germplasm of the study's units (name, accession number when the units give it, PUI from a batch germplasm search), linking to the germplasm pages.

- It gives the journey its way back (study → germplasm), and it is the first real use of M3's registry by another module, which is what the registry was built for.
- Cost: `observationunits?studyDbId=` is the same request `brapi.core`'s units section makes, so it is usually cached (0 calls); the names come from the units (`germplasmName`). PUIs need one `POST search/germplasm` with `germplasmDbIds` (the list) per 1,000 germplasm, only with `POST search/germplasm`; without it the section shows names without PUIs. Same 5-page bound.
- Contributing to `study.section` needs `brapi.core` present; as an optional dependency it is, in both profiles. Without `brapi.core` the entry has no page to appear on.

### 8. Routes and permissions

| Route                                                         | Answer                                                                                       | 422 when                                                                                                                                                                                                    |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/internal/germplasm`                                 | one page of results, `total` (or none), `hasMore`, whether lists are possible (`multiValue`) | `pageSize` outside 1–100, `page` below 0 or above 10,000, a value over 200 characters, more than 100 list values, `q` combined with `list`, a list without `POST search/germplasm` (`search-not-supported`) |
| `GET /api/internal/germplasm/by-pui?pui=`                     | the matches (DbId, name, accession number), at most 20                                       | `pui` missing, empty or over 500 characters                                                                                                                                                                 |
| `GET /api/internal/germplasm/{germplasmDbId}`                 | the germplasm, its origin points, and the sections the caller may see                        | a DbId that fails the path check or is over 200 characters                                                                                                                                                  |
| `GET /api/internal/germplasm/{germplasmDbId}/mcpd`            | the section "Passport (MCPD)"                                                                | same                                                                                                                                                                                                        |
| `GET /api/internal/germplasm/{germplasmDbId}/studies`         | the section "Studies"                                                                        | same                                                                                                                                                                                                        |
| `GET /api/internal/studies/{studyDbId}/germplasm` (section 7) | the study section "Germplasm in this study"                                                  | same, for the study's DbId                                                                                                                                                                                  |

- **One permission, `brapi.germplasm.read`** ("Search germplasm and see its passport"), on every route, page and menu entry, given to the role `user` through `authz.defaultRole`. Admin holds every permission. Roles hide features, not data.
- **Tests:** each route answers 401 without a session and 403 for a role without the permission, and one 422 per route for invalid input.
- **No public API (v1) route** (backlog, "Public API").
- **Menu:** "Germplasm" under the section "Explore", below Locations. The search page and the germplasm page join `WIDE_PAGES` (backlog, "Wide pages").

### 9. Errors

The same mapping as ADR-0005, section 9, never a 500 and never a body from the server:

| `BrapiError` kind                                                                                   | Answer                                  | The page shows                                                                                               |
| --------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `busy`                                                                                              | 503 `brapi-busy`, `Retry-After`         | "The BrAPI server is busy. Try again in N seconds." with "Try again"; the form keeps its values              |
| `timeout` (a slow search, or a `202` not ready within 60 s)                                         | 502 `brapi-unavailable`, kind `timeout` | "The BrAPI server did not answer this search in time. Try a narrower search, or try again." with "Try again" |
| `http`, `network`, `redirect`, `too-large`, `invalid-response`, `address-refused`, `not-configured` | 502 `brapi-unavailable`, with the kind  | "The BrAPI server can't be reached right now." with "Try again"                                              |
| `query-not-supported`                                                                               | 422 `search-not-supported`              | "This server can only search one value per field." (the form prevents it)                                    |
| `not-offered`, `not-declared` on a required call                                                    | 404, as the module gate answers         | the shell's "not found"                                                                                      |
| `not-offered` on an optional call                                                                   | not an error: that part is left out     | nothing                                                                                                      |

The loaders catch `brapi-busy` and `brapi-unavailable` and return them as data (an `Alert` in the shell, as in M3). Sections show their failure in place and keep the page. The `brapi.core` failure messages (`explore.failure.*`) are reused through the same keys in `brapi.germplasm`'s catalogue, not imported.

### 10. Fixtures

- **`mira-0.6.0` is enough for the journey** and for every part MIRA offers: 10 germplasm (5 with a PUI, 5 without), MCPD for 5 (so a germplasm without a passport too), units placing each germplasm in 1–3 of the 3 recorded studies, `search/germplasm`, no single-item call. The E2E journey searches `ZEA 324` by accession number, opens its passport and jumps to one of its 2 studies. **No re-recording**; the recorder is not changed.
- **`minimal` gains, by hand**, what the specification allows and MIRA lacks:
  - synonyms with types, donors with a donor PUI, storage types, taxon ids, an authority;
  - `germplasmOrigin` with a `Point` and with a bare `Polygon`; an MCPD collecting site with decimal coordinates, and one with coordinates out of range;
  - a germplasm without a PUI, and a PUI with characters that need encoding in a query (`urn:example:HOR 1030/ä?x#1`);
  - two germplasm sharing one PUI (the by-PUI chooser);
  - MCPD for a few more germplasm, with `remarks` holding `<script>` and Markdown, a `donorAccessionPui` as a DOI (`doi:10.…`), as `https:` and as `javascript:`;
  - a germplasm in two studies already exists (`germ-001` is in four).
  - It keeps `germplasm/{germplasmDbId}` and `search/germplasm`.
- **`brapi-mock`** already honours `page`/`pageSize` in a search body and the `202` switch; no code change is expected.

### 11. Smoke

The nightly smoke test gains the M4 journey (maintainer's answer 6). The test server shows no germplasm without a token, so `smoke.yml` sets its public dummy-user token as plain `SMOKE_BRAPI_TOKEN: XXXX` in the workflow's `env`, not as a secret. `XXXX` is documented in the README of the BrAPI Java test server (`plantbreeding/brapi-Java-TestServer`, "Dummy User Tokens": a dummy user), and the hosted server accepted it on 2026-12-22 (74 germplasm). The journey makes no assumption about the sandbox's data: open the germplasm search, browse the first page, open the first germplasm with a name, check the page shows that name; if its "Studies" section lists a study, follow the link and check the study page. One retry, as in M3. M3's study journey is unaffected: a token only widens what it sees.

MIRA stays covered by `mira-0.6.0` in every pull request and by the manual run against MIRA (backlog, "A smoke run against MIRA").

### 12. Delivery: two pull requests

1. **Module, search and routes:** `brapi.client`'s `searchPage` and `readOne`; `@divportal/contracts/sections` and `brapi.core` switched to it; the module, its manifest, the search service and route, the search page, the by-PUI route and page, permissions, `minimal` additions, unit and integration tests, the gating tests for `GET germplasm` and `POST search/germplasm`.
2. **Page, registry, E2E and smoke:** the germplasm page with the map, its two sections and their routes, the `germplasm.section` registry and the fixture section, the study section (if accepted), wide pages, the E2E journey, the smoke spec (if accepted), docs and the release changeset.

Both go into `dev` before `release/0.5.0`.

## Consequences

- Search scales to any server size at 1–2 calls per page, at the price of exact matching only, no facets, no sorting and no origin filter, because BrAPI 2.1 offers none of them.
- A germplasm page costs 3 calls on MIRA, cold.
- Collections and results link by PUI through `/germplasm/pui?id=`, which survives a change of the server's DbIds.
- Pages with sections share one server-side implementation.

### Changes to `brapi.client`

- `searchPage()`: one page of a search, with its pagination.
- `readOne()` moves here from `brapi.core`.

### Changes to `brapi.core`

- Its section code comes from `@divportal/contracts/sections`; `readOne()` from `brapi.client`. Its public API is unchanged.

### Changes to copied Scorpion code

- **contracts:** `sections.ts` (the entry schema and the server-side filter of page sections). Generic, can be offered back.

### New runtime dependencies

None for the module itself: the table and the clipboard use what exists (ui-kit, the browser API). The maps brought `leaflet` into ui-kit ([ADR-0007](0007-osm-maps.md)).

## Maintainer's answers (2026-12-22)

1. **Exact search:** accepted. Name, accession number and PUI match exactly and case-sensitively; partial search goes to the backlog as a local name index (section 2).
2. **Origin:** not a search filter in M4. Origin search is deferred to a later local index (backlog), and the plan's M4 line is amended. Origin is still **shown**: a column in the result table (`countryOfOriginCode`), the field on the page, and the origin and collecting coordinates on the map (sections 2 and 3).
3. **MIRA's `species`:** no quirk flag. A species that already starts with the genus is shown without repeating the genus, filters are sent as typed, and the deviation is reported to the MIRA team (section 3).
4. **Germplasm without a PUI:** M4 shows "no PUI" and no copy button; what M7 stores for them goes to the backlog for M7's ADR (section 6).
5. **"Germplasm in this study":** in M4, in the second pull request (section 7).
6. **Smoke:** the M4 journey joins the nightly smoke test, with the public test token `XXXX` as plain `env` in `smoke.yml` (section 11).
7. **Delivery:** two pull requests (section 12).

## Found while implementing (2026-12-22)

- **The problem mapping moved too.** Besides `readOne()`, `brapi.core`'s `problemOf()` and `asProblem()` (ADR-0005, section 9) moved into `brapi.client`'s public API, so both feature modules answer BrAPI failures with one implementation. `brapi.core`'s public API is unchanged.
- **Which values count as PUIs.** A URL (`https://…`), a `doi:` or `urn:` identifier, or a bare DOI (`10.<registrant>/…`). Section 2 said `scheme:`, but MCPD's own identifiers (`INSTCODE:ACCENUMB`, such as `IPK:HOR 1000`) have a colon and are names; they are searched as names and accession numbers. A PUI without any of these forms (the test server's `0000000001`) is found through `/germplasm/pui?id=`, not through the quick box.
- **Links to the germplasm page come with the page.** The first pull request has the search and the by-PUI route; the names in the search's table, and the page `/germplasm/pui`, become links with the germplasm page in the second, so `dev` never links to a page it does not have.
- **The menu icon** is `list`, like the other entries of Explore: the shell's icon table is closed and has no magnifier.
- **MIRA answers an MCPD for all 11 germplasm** now; the recorded set keeps the 5 it recorded, which gives a germplasm without a passport. No re-recording.
- **Map points moved to `brapi.client` too.** `pointOf()` (GeoJSON) moved there from `brapi.core`, beside a new `pointOfDecimals()` for MCPD's decimal degrees, so both modules draw maps from one implementation. `brapi.core` re-exports it; its public API is unchanged.
- **brapi.core is an optional peer.** A profile may hold brapi.germplasm without brapi.core: the study section is then skipped and the studies are not links. The module asks the kernel's module states whether brapi.core is on, since `isOn()` refuses a module the profile does not hold (an integration test found that 500).
- **`/germplasm/pui` is a fixed route** beside `/germplasm/:germplasmDbId`; a germplasm whose DbId is `pui` is reached through the API only. No known server uses it.
- **Maps on OpenStreetMap.** At review, the maintainer asked for real OSM maps with Leaflet for every map, in this pull request. [ADR-0007](0007-osm-maps.md) records it; it adds the runtime dependency `leaflet` (section "New runtime dependencies" above said none).
- **The smoke specs share one step** (`apps/web/e2e/smoke/connect.ts`): each connects the server again, which is harmless, so either spec runs alone.
