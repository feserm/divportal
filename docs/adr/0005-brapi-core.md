# ADR-0005: `brapi.core`, browsing programs, trials, studies and locations

- Status: accepted; section 7's base map superseded by [ADR-0007](0007-osm-maps.md)
- Date: 2026-12-22
- Milestone: M3

## Context

M3 is the first feature module that reads BrAPI. Researchers browse programs, trials, studies and locations with facets, and open one study to understand it. Later modules (phenotyping in M5, collections in M7) add sections to the study page without editing it (`docs/implementation.md`, M3).

`brapi.core` is the first real user of capability gating ([ADR-0003](0003-capability-gating.md)) and of `brapi.client` ([ADR-0004](0004-brapi-client.md)). Constraints:

- **One shared token, one budget.** About 50 requests per minute across all users (ADR-0004, section 6). No user action may cost more than 50 BrAPI calls (plan, section 6), and pages should load in under 3 s from cache.
- **Generic.** Code against BrAPI 2.1 and use the single-item and `search/studies` calls when they are offered (BrAPI rule 3).
- **Untrusted text.** Every string from the server is rendered escaped.

### What BrAPI 2.1 and MIRA 0.6.0 give

Checked against the vendored specification and, read-only, against MIRA 0.6.0 (the ARC of the recorded set) on 2026-12-22:

- **MIRA offers** `programs`, `trials`, `studies`, `studytypes`, `locations`, `variables`, `observationunits` (and 9 other calls). It offers **no** `seasons`, `search/studies`, `observationlevels` and no single-item call for studies, trials, programs or locations.
- **`GET` filters match exactly.** `studies?studyName=Field` finds nothing; `studyName=Field Trial 2016` finds one. BrAPI has no free-text filter.
- **The 2.1 `Study` has no `programDbId`.** A study's program comes through its trial (`Trial.programDbId`). `GET studies?programDbId=` exists as a filter, and MIRA honours it.
- **`Study.seasons` is a list of `seasonDbId` strings.** A season's name and year need `GET seasons`.
- **`Study.observationLevels` is empty on MIRA**, while its units name their level in `observationUnitPosition.observationLevel.levelName` (`Plant`).
- **`Study.observationVariableDbIds`** lists the variables observed, and `GET variables?studyDbId=` returns them on MIRA.
- **Sorting.** The spec's `sortBy` is an enum per list: for studies `studyName`, `studyType`, `studyLocation`, `programName` and the `DbId`s (no dates); for trials also `startDate` and `endDate`. MIRA sorts by the values it can and answers `400` to a value outside the enum (`sortBy=startDate` on studies), which the spec allows. **No disagreement** between MIRA and the spec was found.
- **Location coordinates** are GeoJSON (a `Point` or a `Polygon`, WGS84). MIRA gives a `Point` for each of its 3 locations.
- **Size.** The ARC has 1 program, 1 trial, 7 studies, 3 locations; a study has about 275 units. The recorded set `mira-0.6.0` holds 3 of the 7 studies with 8 units each.

## Decision

### 1. The module's BrAPI declaration

| Call                                                                                   | Kind     | Used for                                                                 | Without it                                      |
| -------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| `GET programs`                                                                         | required | the program list, the program facet's labels, the study page's program   | the module is unavailable                       |
| `GET trials`                                                                           | required | the trial list, a study's program (through its trial)                    | the module is unavailable                       |
| `GET studies`                                                                          | required | the study list, the study page (filtered by `studyDbId`)                 | the module is unavailable                       |
| `GET locations`                                                                        | required | the location list and map, the location facet, the study page's location | the module is unavailable                       |
| `GET studytypes`                                                                       | required | the study-type facet's values                                            | the module is unavailable                       |
| `GET seasons`                                                                          | optional | the season facet (names and years of `Study.seasons`)                    | the season facet hides                          |
| `GET studies/{studyDbId}`                                                              | optional | the study page reads one study                                           | nothing hides: `GET studies?studyDbId=` instead |
| `GET trials/{trialDbId}`, `GET programs/{programDbId}`, `GET locations/{locationDbId}` | optional | the study page reads its trial, program and location                     | nothing hides: the filtered list call instead   |
| `GET variables`                                                                        | optional | the study page's section "Variables observed" (`variables?studyDbId=`)   | that section hides                              |
| `GET observationunits`                                                                 | optional | the study page's section "Observation units" (counts per level)          | that section hides                              |

- **Variables and unit counts** use `variables` and `observationunits`, not `observations`: the variables come with their names in one call, and counting units needs no observations, which are time series on MIRA (thousands per study).
- The plan's required list (`studies`, `trials`, `programs`, `locations`, `studytypes`) is kept as is. `studytypes` could be optional (the types can be read from the studies themselves), but the plan names it required and every server that has studies offers it; I don't propose a change.
- **Not declared:** `POST search/studies`, because the catalogue read (section 2) filters locally and never sends a multi-valued filter. It comes with the page-by-page mode, if that is built.
- **No `observationlevels`.** It would give the level names of a study, but MIRA doesn't offer it, and counting the units gives the names anyway (section 4).

### 2. Lists and facets: a catalogue read once, filtered locally

Each list reads its **whole entity list** through `brapi.client` (`list()`, pages of 1,000), and filters, counts, searches, sorts and pages **in `brapi.core`'s service**. The whole read is cached by `brapi.client` under one key per page, so it is shared by every user and costs `ceil(n / 1000)` calls per cache lifetime per deployment, not per person.

Why not pass the filters to BrAPI page by page:

- **Facet counts** come for free from the whole list. BrAPI returns none, and counting per value would be a loop of live calls (BrAPI rule 6).
- **Several values in one facet** (two locations) work. With `GET` only, BrAPI 2.1 takes one value per parameter, and MIRA has no `search/studies` (ADR-0004, section 4).
- **Free text and every sort** work, including dates, which `sortBy` cannot sort for studies.
- **Program, through trials.** A study's program is joined from the trial list, which the study list needs anyway for trial names.
- `brapi-mock` needs no `sortBy` or join logic.

**The catalogue limit.** A new setting of `brapi.core`, `catalogueLimit` (default 5,000 rows per list, at most 20,000), bounds the read. 5,000 studies are 5 calls on a cold cache. A list with more rows than the limit (known from the first page's `totalCount`) is **not truncated**: its route answers the problem `brapi-list-too-large` and the page says so, with the hint that the operator can raise the limit. A page-by-page mode for very large servers (filters passed to `GET` or `search/studies`, sorting by `sortBy`, no counts and no free text) is **not built in M3**; it goes to the backlog until a deployment needs it (maintainer's answer 1). The operator changes the limit in `brapi.core`'s settings (the generic settings form, `/admin/settings/brapi.core`).

**Facets per list**, all multi-select checkboxes (`Facets`, with `FacetSearch` above 15 options), each option with its count within the other facets' selection:

| List      | Facets                                                                                           | Free text over                | Default sort |
| --------- | ------------------------------------------------------------------------------------------------ | ----------------------------- | ------------ |
| Programs  | crop (`commonCropName`), type (`programType`)                                                    | name, abbreviation            | name         |
| Trials    | program, location (from the trial's studies), crop                                               | name                          | name         |
| Studies   | program (through the trial), trial, location, study type, season (only with `GET seasons`), crop | name, code                    | name         |
| Locations | country (`countryCode`, else `countryName`), type (`locationType`)                               | name, abbreviation, institute | name         |

- **Facet values and labels** come from the reference lists, read whole with the same limit: `programs`, `trials`, `locations`, `studytypes`, `seasons` (name and year). A value that a row carries but the reference list lacks is shown by its id. An option with a count of 0 is hidden unless it is selected. A facet with no options is hidden.
- **Facet values in the address.** `Facets` accepts only `[A-Za-z0-9._:@/+-]{1,100}`. DbIds and study types are free strings (MIRA's type is `plant phenotyping protocol`). A value that fits is written as it is; any other is written as `b64:` plus its base64url form; a value whose form is longer than 100 characters cannot be selected (it still counts and shows). No change to `Facets`.
- **Missing names.** A row without a name (the BrAPI test server has studies with no name, type or location) is shown by its DbId, and a row without a value for a facet counts under none of its options.
- **Free text** is a case-insensitive substring match over the fields listed, at most 100 characters. It never goes to BrAPI.
- **Links between lists** are facets: a program links to `/trials?f.program=<id>` and `/studies?f.program=<id>`; a trial to `/studies?f.trial=<id>`; a location to `/studies?f.location=<id>`.

### 3. Paging and sorting in the UI

- **Server-side paging in `brapi.core`'s route** (default 25 rows, at most 100), over the locally filtered catalogue. The browser never receives the whole list.
- **Sorting** by any column of the table, done locally, with a stable tie-break on the DbId. `sortBy` is not sent to BrAPI.
- **The cost of a list page** on a cold cache for MIRA: studies 1 + trials 1 + programs 1 + locations 1 + studytypes 1 = **5 calls**; then **0** until the cache expires (default 1 h, `brapi.client`'s `cacheTtlSeconds`). A new study appears within that lifetime; the operator can lower `cacheTtlSeconds.studies`.
- **Parsing.** A list request reads the cached pages from Postgres and parses them. To avoid parsing 5,000 studies on every request, `brapi.core` keeps the parsed list in the process for 30 s. This is a memo of the cache, not a second cache (see "Found while implementing").

### 4. The study page

`/studies/:studyDbId` shows, in this order:

| Part                                                                                                                              | Source                                                                                                                                                          | Calls (cold)                     |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Name, code, PUI, description, type, dates, active, crop, licence, design, growth facility, cultural practices, documentation link | `studies/{studyDbId}` when offered, else `studies?studyDbId=`                                                                                                   | 1                                |
| Trial and program (breadcrumb and links)                                                                                          | `trials/{trialDbId}` when offered, else `trials?trialDbId=`; the program's name from the trial (`programName`), else `programs/{id}` or `programs?programDbId=` | 1–2                              |
| Location (name, country, institute, coordinates, a link to its studies)                                                           | `locations/{locationDbId}` when offered, else `locations?locationDbId=`                                                                                         | 1                                |
| Seasons                                                                                                                           | the whole `seasons` list, shared with the facet, only with `GET seasons`; else the ids as given                                                                 | 0–1                              |
| Contacts                                                                                                                          | the study's `contacts`                                                                                                                                          | 0                                |
| Section "Variables observed" (name, trait, method, scale)                                                                         | `variables?studyDbId=`                                                                                                                                          | 1                                |
| Section "Observation units" (count per level, total)                                                                              | `observationunits?studyDbId=`, all pages                                                                                                                        | `ceil(units / 1000)`, at most 10 |
| Sections of other modules                                                                                                         | the `study.section` registry (section 5)                                                                                                                        | theirs                           |

- **Single item or filtered list.** One function decides per entity: the single-item call when the module may use it (`brapi.may()`), else the list call filtered by the DbId, taking the one result. No result, or a `404` from the single-item call, is a 404 problem `study-not-found`. Two results for one DbId are an `invalid-response`.
- **Seasons** are looked up in the whole `seasons` list that the season facet reads anyway (one call, cached and shared), not with one call per season.
- **Unit counts** are counted from the units themselves, by `observationUnitPosition.observationLevel.levelName` (as written; `Plant` and `plant` are different levels), with units that have no level counted as "no level". Reading all units costs `ceil(n / 1000)` calls, so the section reads at most **10 pages** (10,000 units). Above that it shows the total from `metadata.pagination.totalCount` and says that counts per level are not shown for so many units. The study's own `observationLevels` is shown only when the server fills it.
  - Rejected: one `observationunits?observationUnitLevelName=<level>&pageSize=1` call per level. It is cheaper for big studies but needs the level names first, which MIRA's study doesn't give, and it is a loop per value.
  - M5 reads the same units for the trial results view, and M6's index will be the cheaper source; the section can switch to the index then.
- **Cost of one study page on a cold cache:** 3–4 calls for the page (study, trial, location, maybe program), plus 1 for variables and 1 per 1,000 units: **5–6 calls for a MIRA study**, at most 15 for a large one. From cache: 0.
- **Contacts are personal data.** The page shows what the server gives for each contact, escaped: name, type (role), institute, e-mail and ORCID. An e-mail becomes a `mailto:` link only when it looks like an address; an ORCID becomes a link to `https://orcid.org/<id>` only when it matches the ORCID pattern. DivPortal stores contacts nowhere but `brapi.client`'s cache, writes them into no log, no audit entry and no search field, and shows them only to signed-in users with the read permission (section 8).

### 5. The `study.section` registry

`brapi.core` owns the registry `study.section`. An entry:

```ts
interface StudySectionEntry {
  /** Unique: `<module id>.<name>` (`brapi.phenotyping.results`). */
  id: string;
  /** Position on the page; brapi.core's own sections take 10 (variables) and 20 (units). */
  order: number;
  /** Message key of the section's heading, in the contributing module's catalogue. */
  label: string;
  /** A permission the contributing module declares; the section is left out for a caller without it. */
  permission: string;
  /** The component's name in the contributing module's `ui/index.ts` `widgets`. */
  component: string;
  /** Optional BrAPI calls the section needs; the kernel checks they are in the module's `brapi.optional` (ADR-0003, section 7). */
  brapi?: BrapiCall[];
}
```

- **Server half.** `brapi.core` validates entries with Zod at start-up (an unknown permission or a duplicate id stops the start). `GET /studies/{studyDbId}` answers, besides the study, the sections the caller may see, in order: it takes `ctx.registryEntries('study.section')` and drops an entry whose module is not `on` (`ctx.modules`), whose permission the caller lacks, or whose `brapi` calls are not all offered (`ctx.capabilities`).
- **Browser half.** The study page draws each section as `<shell.Widget name={section.component} props={{ study }} />` under a heading, where `study` is `{ studyDbId, studyName, trialDbId, locationDbId }`. A section loads its own data through its module's routes, so a slow or failing section never blocks the page. The section components are plain entries of `widgets` in the contributing module's `ui/index.ts`, like dashboard cards, and the shell's widget table (names unique across the profile) finds them. Each module's `ui.test.ts` checks that its `study.section` entries name components its `ui/index.ts` exports.
- **brapi.core's own two sections** ("Variables observed", `brapi: [GET variables]`; "Observation units", `brapi: [GET observationunits]`) are entries of the same registry. So the gating of optional parts is the registry's filter, not `if` branches on the page, and the registry has a real user from day one.
- **Type change.** `UiWidgetProps` describes dashboard tiles. `@divportal/contracts` gains `UiSectionProps<Context>` (`{ context: Context }`), and the shell's `Widget` accepts `props?: UiWidgetProps | UiSectionProps`. The germplasm page (M4) reuses it with its own context.
- **Tests:** one fixture section from a test module (in `apps/server/src/testing/`) that needs a permission and an optional call; no feature section beyond M3's own.

### 6. Identifiers, links and text

- **URLs use the server-local DbIds:** `/studies/<studyDbId>`, and `f.trial`, `f.program`, `f.location` in list addresses. They are stable only within one BrAPI server, which is fine inside one deployment, which reads one server (ADR-0004, answer 3). A link that leaves DivPortal, or that a collection stores, uses PUIs instead (BrAPI rule 7); M3 stores no link. After a change of the base URL, bookmarks may break, and the page then answers its normal "not found".
- **DbIds in paths** go through the shell's path check (no `/`, `..` or control characters). A DbId that contains `/` cannot have a page; it is listed without a link. `brapi.client` encodes path parameters itself.
- **Every BrAPI string is rendered escaped**, as Svelte text. No field M3 shows is Markdown in BrAPI 2.1 (descriptions are plain text), so nothing goes through `packages/sanitize`; line breaks in descriptions are kept with CSS (`white-space: pre-line`).
- **Links from BrAPI data** (`documentationURL`, `dataLinks`, publication PUIs as DOIs) are shown only for `https:` and `http:` addresses, with `rel="noopener noreferrer nofollow"` and an external-link mark. Any other scheme is shown as text.

### 7. The locations map

> Superseded in part (2026-12-22): the map is now drawn with Leaflet on OpenStreetMap's tiles, and the chart adapter has no `map` type ([ADR-0007](0007-osm-maps.md)). Coordinates, locations without coordinates and the table as the text alternative stay as below.

- **Library: ECharts, through ui-kit's chart adapter.** No new runtime dependency. The adapter gains a chart type `map`: points with a longitude, latitude, label and an id, drawn on ECharts' `geo` component with zoom and pan, and a callback when a point is chosen (which goes to that location's studies). The ECharts parts it adds (`GeoComponent`, `ScatterChart`) are imported only when a map mounts.
- **The base map: a bundled world outline, no tiles.** A simplified Natural Earth 1:110m land outline (public domain, about 100 KB as GeoJSON, loaded only with the map) is vendored in ui-kit with its source and licence noted in `THIRD_PARTY_NOTICES.md`. The browser loads nothing from a third party, so the CSP and the privacy notice stay as they are.
  - Map tiles (OpenStreetMap or an operator's tile server) would show roads and terrain, but every view sends the user's address and the area they look at to the tile server, and the CSP's `img-src` would need it. That needs its own ADR and a setting naming the tile server, off by default. It goes to the backlog.
- **Coordinates.** A `Point` is used as given; a `Polygon` or `MultiPolygon` by the mean of its outer ring's positions. A longitude outside −180…180 or a latitude outside −90…90 counts as missing.
- **Locations without coordinates** are in the table only, marked "no coordinates", and the map's caption says how many of the listed locations it cannot show.
- **Accessibility.** The table on the same page is the text alternative, and choosing a point has a keyboard equivalent there. The map follows the facets of the table.

### 8. Routes and permissions

The pages load through **new internal API routes of `brapi.core`**, the pattern every module's loader already follows (`api.GET` in `ui/loaders.ts`): thin handlers, Zod-validated input, one service method each.

| Route                                             | Answer                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /api/internal/programs`                      | rows, total, facets with counts                                                          |
| `GET /api/internal/trials`                        | same                                                                                     |
| `GET /api/internal/studies`                       | same                                                                                     |
| `GET /api/internal/locations`                     | same, each row with its coordinates (or none) for the map                                |
| `GET /api/internal/studies/{studyDbId}`           | the study, its trial, program, location and seasons, and the sections the caller may see |
| `GET /api/internal/studies/{studyDbId}/variables` | the section "Variables observed"                                                         |
| `GET /api/internal/studies/{studyDbId}/units`     | the section "Observation units"                                                          |

- **Query** of the lists: `q` (free text), `f.<facet>` (repeatable), `sort`, `dir`, `page`, `pageSize`. An unknown facet, a bad sort key or a page size above 100 is a 422.
- **One permission, `brapi.core.read`** ("Browse programs, trials, studies and locations"), on every route, page and menu entry. Every signed-in user sees all BrAPI data (security rules), so it is given to the role `user` through `authz.defaultRole`; Admin holds every permission. A role without it hides the feature, not data.
- **No public API (v1) route** in M3 (backlog, "Public API").
- **Rate limit:** the default group. The BrAPI budget is the real limit and is shared.
- **Menu:** one entry "Explore" with Programs, Trials, Studies and Locations below it.

### 9. Errors

A `BrapiError` never reaches the browser as it is. The routes map it to problem+json, never 500 and never a body from the server:

| `BrapiError` kind                                                                                              | Answer                                                     | The page shows                                                                                                  |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `busy`                                                                                                         | 503 `brapi-busy`, `Retry-After` from the error (else 10 s) | "The BrAPI server is busy. Try again in N seconds." with a "Try again" button                                   |
| `http`, `timeout`, `network`, `redirect`, `too-large`, `invalid-response`, `address-refused`, `not-configured` | 502 `brapi-unavailable`, with the kind and nothing else    | "The BrAPI server can't be reached right now." with "Try again"; the operator finds the cause on `/admin/brapi` |
| `not-offered`, `not-declared` on a required call (the module is about to be gated)                             | 404, as the module gate answers                            | the shell's "not found"                                                                                         |
| `not-offered` on an optional call                                                                              | not an error: that part is left out                        | nothing                                                                                                         |
| `query-not-supported`                                                                                          | not reachable in M3 (no multi-valued BrAPI filter is sent) |                                                                                                                 |

- **A page's loader catches** `brapi-busy` and `brapi-unavailable` and returns them as data, so the page draws in the shell with an `Alert` instead of the error page.
- **Sections** show their own error in place and keep the rest of the page.
- **The log** records the kind and the call, as `brapi.client` does.

### 10. Fixtures

- **`mira-0.6.0` is enough** for every list, facet and study-page part: 1 program, 1 trial, 3 studies over 2 of its 3 locations (one location has none, so the map shows a location without studies), 4 variables, 8 units per study at one level. The journey "find a study by location and open it" has two studies at the IPK field site to choose from. **No re-recording.**
- **`minimal` gains, by hand** (it is hand-made already), what the spec allows and MIRA lacks, so every branch runs against a mock:
  - `trials/{trialDbId}`, `programs/{programDbId}` and `locations/{locationDbId}` in its `serverinfo.json` (the mock already serves single objects from the lists);
  - a study with two levels (`plot` and `plant`) and units without a level, for the counts;
  - a location without coordinates and one with a `Polygon`;
  - a study type with a space in it, and a DbId with characters outside the facet pattern, for the `b64:` form.
  - It keeps `seasons`, `studies/{studyDbId}` and `search/studies`. The recorder is not changed.

### 11. The nightly smoke test, against the BrAPI test server

`pnpm test:smoke` runs one Playwright spec, `apps/web/e2e/smoke/study-by-location.spec.ts`, against a stack that it starts with the `full` profile and connects to a real server: the base URL from `SMOKE_BRAPI_URL`, and a token only if `SMOKE_BRAPI_TOKEN` is set, piped into `divportal set-secret` (never an argument). It is excluded from `pnpm test:e2e` and never runs on a pull request.

**The server is the official BrAPI test server**, `https://test-server.brapi.org/brapi/v2` (maintainer's answer 2), not MIRA. The plan's acceptance names MIRA, but MIRA is on a private address at IPK that GitHub's runners cannot reach, and the repository is public, so a self-hosted runner is not an option. The test server is public, so the smoke test runs in GitHub Actions. What it gives, checked on 2026-12-22:

- 148 calls, among them every call `brapi.core` declares, the optional ones MIRA lacks included (`seasons`, the four single-item calls), so the smoke test covers the paths MIRA does not.
- 3 programs, 50 trials, 50 studies, 3 locations (one with a `Polygon`), 57 seasons. Reading needs no token: it answers anonymous requests and its public test tokens, and `401` to any other token.
- **It is a shared, writable sandbox.** 47 of its studies have no name, type or location, presumably written by other users. So the journey makes no assumption about the data: open Locations, take the first location with a study, filter the studies by it, open the first, and check that the study page shows the name (or DbId) from the list. A failure is retried once, and the report says whether the server answered at all.

MIRA itself stays covered by the recorded `mira-0.6.0` set in every pull request, and the recorder remains the manual check against a new MIRA version.

**Where it runs:** its own workflow, `.github/workflows/smoke.yml` (maintainer, 2026-12-22), nightly on `dev` and by hand (`workflow_dispatch`), never on a pull request, so it cannot block one. No token and no secret: the test server is public.

**A token is optional in `brapi.client`.** ADR-0004 sent `Authorization: Bearer` on every request, and without a token every request failed as `not-configured`. A public server such as the test server needs none, so:

- with no token stored, requests go **without** an `Authorization` header; only a missing base URL is `not-configured`;
- a server that needs a token answers `401`, which is the error `http` like any other refusal, and the operator page shows "no token set" beside it;
- everything else stays: the token, when set, goes only to the base URL, and a change of it empties the cache.

### 12. Delivery: two pull requests

1. **`brapi.core` core:** the module and its manifest, the catalogue reads, facets, the list routes and pages (programs, trials, studies, locations as a table), permissions, settings, `minimal` additions, the `redirect` test in `brapi.client`, unit and integration tests, the gating tests for the required calls and `GET seasons`.
2. **Study page and map:** the study page and its routes, the `study.section` registry with its two sections and the fixture section, the map (chart adapter type `map`, the outline), the E2E journey, the smoke test, docs and the release changeset.

Both go into `dev` before `release/0.4.0`.

## Consequences

- Lists answer from one shared read per cache lifetime, with facet counts, multi-select, free text and any sort, at the price of reading the whole list (bounded by `catalogueLimit`). A server with more than 5,000 studies needs the operator to raise the limit, or the page-by-page mode from the backlog.
- A cold study page costs 5–6 calls on MIRA, which fits the burst of the shared budget.
- Later modules add study sections through a registry entry and a widget component, with no change to `brapi.core`.
- The first chart type that is not a chart: the adapter grows a map, still behind the adapter.

### Changes to `brapi.client`

- The token is optional (section 11).
- A test that a `3xx` answer is refused as `redirect` and never followed (found at Gate 1).

### Changes to copied Scorpion code

- **ui-kit:** the chart adapter's type `map` with a choose callback, and the bundled outline.
- **contracts / ui-kit:** `UiSectionProps`, and `Widget` accepting it.

Both are generic and can be offered back.

## Maintainer's answers (2026-12-22)

The draft left five questions open:

1. **Very large servers:** the catalogue limit is accepted, editable by the operator in `brapi.core`'s settings. The page-by-page mode goes to the backlog (section 2).
2. **Smoke test:** against the official BrAPI test server, `https://test-server.brapi.org/brapi/v2`, which GitHub's runners can reach, without a token, in its own workflow `smoke.yml` (section 11). This replaces "against MIRA" in the plan's acceptance for M3, and makes the token optional in `brapi.client`.
3. **Map base:** the bundled Natural Earth outline (section 7).
4. **Gate 1, a fresh sign-in before replacing a secret:** stays in the backlog, not in M3.
5. **Gate 1, is the MIRA token read-only?** Yes: the token is limited to reading (`GET` and the `POST` of `search/*`) on MIRA's side. Recorded in `docs/security/brapi-token.md`. DivPortal's own `write-refused` stays as the second line.

## Found while implementing (2026-12-22)

- **`GET studytypes` is required but not read.** The study-type facet takes its values from the studies themselves, which gives the same options without a call. The call stays required, as the plan says.
- **No `active` facet.** MIRA leaves `active` empty, and a yes/no facet needs labels in two languages for a value the server rarely fills. Section 2's table is corrected.
- **The memo is not told about a new token or base URL.** It expires after 30 s in every process; telling every process would need an event per process. The backlog has the item.
- **A row without a name** shows its DbId, marked as such (the BrAPI test server has such studies).
- **The map draws every matching location, not one page.** The table pages, but section 7 says the map follows the facets, so the locations route also gives the points of all matching locations (`map.points`) and how many have no coordinates (`map.withoutCoordinates`). The chart adapter's `map` type takes the places as categories and their longitude and latitude as two series, so its table and keyboard reading work as for any chart; Enter on a place, or a click on a point, opens its studies.
- **A section's component is a widget.** `UiWidgets` (contracts) and the shell's `Widget` accept `UiSectionProps<Context>` (`{ context }`) beside the dashboard's props, so a section is served like any widget and needs no second loader.
- **The scheduled smoke run starts from `main`.** GitHub runs a `schedule` from the workflow file of the default branch, so `smoke.yml` checks out `dev` for the nightly run, and the nightly starts only once the file is on `main` (with release 0.4.0). A run by hand works on any branch at once.
- **The smoke test passed against the BrAPI test server** on 2026-12-22, run locally with `SMOKE_BRAPI_URL=https://test-server.brapi.org/brapi/v2/ pnpm test:smoke`.
