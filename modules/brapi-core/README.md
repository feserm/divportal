# brapi.core

Programs, trials, studies and locations of the BrAPI server, as lists with facets. Design and decisions: [DivPortal ADR-0005](../../docs/adr/0005-brapi-core.md).

Status: M3, first part: the four lists, their routes and pages. The study page, the `study.section` registry and the map of the locations follow in the second part.

## Manifest

| Part           | Value                                                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id             | `brapi.core`                                                                                                                                                |
| tables         | none: everything it shows is read through `brapi.client`, whose cache keeps it                                                                              |
| dependencies   | `brapi.client` (every BrAPI read), `core.authz` (permission checks); `core.ui-shell` optional (the pages)                                                   |
| BrAPI calls    | requires `GET programs`, `GET trials`, `GET studies`, `GET locations`, `GET studytypes`; optional `GET seasons` ([below](#brapi-calls))                     |
| permissions    | `brapi.core.read` (browse programs, trials, studies and locations); the role `user` holds it by default (`authz.defaultRole`), Admin holds every permission |
| settings       | `catalogueLimit` ([below](#settings))                                                                                                                       |
| routes         | `GET /programs`, `GET /trials`, `GET /studies`, `GET /locations` (all `brapi.core.read`)                                                                    |
| registries     | contributes `ui.routes` and `ui.nav` (the section Explore: `/programs`, `/trials`, `/studies`, `/locations`), `authz.defaultRole`                           |
| jobs, events   | none                                                                                                                                                        |
| public service | none yet                                                                                                                                                    |

## BrAPI calls

| Call             | Kind     | Without it                                                                                                      |
| ---------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| `GET programs`   | required | the module is unavailable                                                                                       |
| `GET trials`     | required | the module is unavailable                                                                                       |
| `GET studies`    | required | the module is unavailable                                                                                       |
| `GET locations`  | required | the module is unavailable                                                                                       |
| `GET studytypes` | required | the module is unavailable (as the plan says; the study-type facet takes its values from the studies themselves) |
| `GET seasons`    | optional | the season facet of the studies hides                                                                           |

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

## Settings

| Key              | Default | Meaning                                                                                                                                                          |
| ---------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogueLimit` | 5000    | The most rows a list reads (1 to 100,000). A list with more says so instead of showing part of them; raising it costs one request per 1,000 rows on a cold cache |

The operator changes it in the generic settings form, `/admin/settings/brapi.core`.

## Tests

- `service/catalogue.test.ts`: facet values in the address, filtering and counts with known answers, free text, sorting and paging; the program of a study through its trial, the season facet only with `GET seasons`; the point of a location.
- `ui/ui.test.ts`: the two halves of the pages agree, each behind the declared permission.
- `apps/server/src/brapi-core-routes.test.ts`: every list against `minimal` and `mira-0.6.0`; the journey's filter by location; 403 and 401; 422 for an unknown facet, sort or value; each required call switched off makes the module disappear, `GET seasons` switched off hides only the season facet; busy, failing and over-the-limit answers.
