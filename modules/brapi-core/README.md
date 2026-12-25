# brapi.core

Programs, trials, studies and locations of the BrAPI server, as lists with facets and a map of the locations; the study page, and the registry `study.section` through which later modules add sections to it. Design and decisions: [DivPortal ADR-0005](../../docs/adr/0005-brapi-core.md).

Status: M3 complete.

## Manifest

| Part           | Value                                                                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id             | `brapi.core`                                                                                                                                                                                                                                                                         |
| tables         | none: everything it shows is read through `brapi.client`, whose cache keeps it                                                                                                                                                                                                       |
| dependencies   | `brapi.client` (every BrAPI read), `core.authz` (permission checks); `core.ui-shell` optional (the pages)                                                                                                                                                                            |
| BrAPI calls    | requires `GET programs`, `GET trials`, `GET studies`, `GET locations`, `GET studytypes`; seven optional calls ([below](#brapi-calls))                                                                                                                                                |
| permissions    | `brapi.core.read` (browse programs, trials, studies and locations); the role `user` holds it by default (`authz.defaultRole`), Admin holds every permission                                                                                                                          |
| settings       | `catalogueLimit` ([below](#settings))                                                                                                                                                                                                                                                |
| routes         | `GET /programs`, `GET /trials`, `GET /studies`, `GET /locations`, `GET /studies/{studyDbId}`, `…/variables`, `…/units` (all `brapi.core.read`)                                                                                                                                       |
| registries     | declares `study.section` ([below](#the-registry-studysection)); contributes `ui.routes`, `ui.nav` (the section Explore), `authz.defaultRole`, `study.section`                                                                                                                        |
| UI             | pages `/programs`, `/trials`, `/studies`, `/locations`, `/studies/:studyDbId`; widgets `brapi-core-variables`, `brapi-core-units` (its two sections)                                                                                                                                 |
| jobs, events   | none                                                                                                                                                                                                                                                                                 |
| public service | `ctx.deps['brapi.core'].explore`: the trials with their studies, one trial, one study (name, location, seasons), read through the catalogue's memo; it checks no permission (ADR-0009, section 1). `public.ts` also exports the registry's name, its entry schema and `StudyContext` |

## BrAPI calls

| Call                                                                                                              | Kind     | Without it                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| `GET programs`                                                                                                    | required | the module is unavailable                                                                                       |
| `GET trials`                                                                                                      | required | the module is unavailable                                                                                       |
| `GET studies`                                                                                                     | required | the module is unavailable                                                                                       |
| `GET locations`                                                                                                   | required | the module is unavailable                                                                                       |
| `GET studytypes`                                                                                                  | required | the module is unavailable (as the plan says; the study-type facet takes its values from the studies themselves) |
| `GET seasons`                                                                                                     | optional | the season facet of the studies hides, and a study page shows season DbIds instead of names                     |
| `GET studies/{studyDbId}`, `GET trials/{trialDbId}`, `GET programs/{programDbId}`, `GET locations/{locationDbId}` | optional | the study page reads the object through its list, filtered by the DbId (as on MIRA 0.6.0)                       |
| `GET variables`                                                                                                   | optional | the study page's section "Variables observed" hides                                                             |
| `GET observationunits`                                                                                            | optional | the study page's section "Observation units per level" hides                                                    |

## How the lists read

Each list reads its whole entity list once through `brapi.client` (pages of 1,000, cached there for every user), and the lists it joins, then filters, counts the facets, searches the names, sorts and pages here (ADR-0005, section 2). A study's program comes through its trial, because the BrAPI 2.1 study has none. Nothing is sent to BrAPI as a filter or a sort, so every facet takes several values and every column sorts.

| List      | Reads (cold cache)                                             | Facets                                             | Free text over                |
| --------- | -------------------------------------------------------------- | -------------------------------------------------- | ----------------------------- |
| Programs  | programs                                                       | crop, type                                         | name, abbreviation            |
| Trials    | trials, programs, studies, locations                           | program, location (where its studies are), crop    | name                          |
| Studies   | studies, trials, programs, locations, and seasons when offered | program, trial, location, study type, season, crop | name, code                    |
| Locations | locations, studies                                             | country, type                                      | name, abbreviation, institute |

Each facet option carries its count within the text and the other facets' selection. A value that does not fit the address's pattern (a study type with spaces) is written as `b64:` plus its base64url form. A parsed list is kept in the process for 30 s, so a list request does not parse the same objects again; it is not a second cache, and `brapi.client`'s cache lifetimes decide how fresh the data is.

Errors (ADR-0005, section 9): a busy BrAPI server is `503` with `Retry-After` (problem `brapi-busy`), a failing one `502` (`brapi-unavailable`), a list over the limit `409` (`brapi-list-too-large`). The pages show each as a message inside the shell, never the error page and never the server's answer.

The locations route also gives the points of its map: every location that matches the text and the facets, on all pages, with coordinates (a `Point`, or the mean of a `Polygon`'s outer ring), and how many have none. The map is ui-kit's `PlaceMap`: Leaflet on OpenStreetMap's tiles ([ADR-0007](../../docs/adr/0007-osm-maps.md)), so each view sends the visitor's IP address to OSM. Choosing a circle, or a place's button in the map's table, opens that location's studies.

## The study page

`/studies/:studyDbId` shows the study with its trial, program (through the trial), location, seasons and contacts, and below them the sections of `study.section` (ADR-0005, section 4). On a cold cache it costs the study, its trial and its location (single-item calls when offered, else the filtered list), the program only when the trial gives no program name, and the seasons list when the study has seasons and the server offers it; then each section's own reads. Contacts are personal data: the page shows what the server gives, escaped, and nothing more; a `mailto:` link only for something that looks like an address, an ORCID link only for an ORCID iD. A `documentationURL` becomes a link only when it is `http` or `https`. A study the server does not have is `404`.

The units section reads at most 10 pages of 1,000 units; above that it shows the total only.

## The registry `study.section`

A module adds a section to the study page by contributing an entry and serving its component as a widget of its `ui/index.ts`:

| Field        | Meaning                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `id`         | unique, `<module id>.<name>`; a duplicate stops the start                                                |
| `order`      | position on the page (default 100); brapi.core's own sections take 10 and 20                             |
| `label`      | message key of the heading, in the contributing module's catalogue                                       |
| `permission` | a permission the contributing module declares (checked at start); the section hides without it           |
| `component`  | the widget's name in the contributing module's `ui/index.ts`; it receives `UiSectionProps<StudyContext>` |
| `brapi`      | optional calls of the contributing module's `brapi.optional`; the section hides while one is not offered |

The page asks the server which sections the caller sees: the contributing module is on, the permission is held, every call is offered. The contributing module needs `brapi.core` as a dependency (an optional peer is enough: without brapi.core its entry is skipped), since it contributes to its registry. brapi.germplasm adds "Germplasm in this study" this way (ADR-0006, section 7), brapi.phenotyping "Trait summary" (ADR-0009). The section code itself lives in `@divportal/contracts/sections`, shared with brapi.germplasm's `germplasm.section`; `readOne`, the problem mapping and the map points come from `brapi.client`. Its component loads its own data through its own routes; `StudyContext` holds the study's DbId and name, its trial's and its location's DbIds.

## Settings

| Key              | Default | Meaning                                                                                                                                                          |
| ---------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogueLimit` | 5000    | The most rows a list reads (1 to 100,000). A list with more says so instead of showing part of them; raising it costs one request per 1,000 rows on a cold cache |

The operator changes it in the generic settings form, `/admin/settings/brapi.core`.

## Tests

- `service/catalogue.test.ts`: facet values in the address, filtering and counts with known answers, free text, sorting and paging; the program of a study through its trial, the season facet only with `GET seasons`; the point of a location.
- `service/study.test.ts`: the single-item call or the filtered list, the units per level with known answers, which server values may become links.
- `ui/ui.test.ts`: the two halves of the pages agree, each behind the declared permission, and every own section's component is served.
- `apps/server/src/brapi-core-routes.test.ts`: every list and the study page against `minimal` (single-item calls) and `mira-0.6.0` (filtered lists); the journey's filter by location; 403 and 401 on every route; 422 for an unknown facet, sort or value and an over-long DbId; each required call switched off makes the module disappear, `GET seasons` switched off hides only the season facet, `GET variables` and `GET observationunits` each hide only their section; busy, failing and over-the-limit answers.
- `apps/web/e2e/brapi-server.spec.ts` (stack `brapi`, mock with `mira-0.6.0`): the journey "find a study by location and open it", with the map, and the study page with a section of the fixture module `test.study-section`.
- `apps/web/e2e/smoke/study-by-location.spec.ts` (`pnpm test:smoke`, nightly): the same journey against the BrAPI test server.
