# brapi.phenotyping

The observation variables of the BrAPI server and the results of its trials: the variable list and page, and the trial results (units or germplasm × variables, one value per unit and variable from its time series), read study by study within the bounds of one view. Design and decisions: [DivPortal ADR-0009](../../docs/adr/0009-brapi-phenotyping.md).

Status: M5 in progress (PR 1: the module, the variables, and the reads and routes of the trial results). The results page, distributions, the observation unit page, selection and the page sections follow.

## Manifest

| Part         | Value                                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id           | `brapi.phenotyping`                                                                                                                                                                        |
| tables       | none: everything it shows is read through `brapi.client`, whose cache keeps it; a parsed frame per study is remembered in memory for 60 s                                                  |
| dependencies | `brapi.client` (every BrAPI read), `core.authz` (permission checks), `brapi.core` (trials, studies, locations and seasons through its public service `explore`); optional: `core.ui-shell` |
| BrAPI calls  | requires `GET variables`, `GET observationunits`, `GET observations`; five optional calls ([below](#brapi-calls))                                                                          |
| permissions  | `brapi.phenotyping.read` (see variables, trial results and observation units); the role `user` holds it by default (`authz.defaultRole`), Admin holds every permission                     |
| settings     | `resultsLimit` (observations per results view, default 200,000, at most 1,000,000), `variableLimit` (variables in the list, default 5,000)                                                 |
| routes       | `GET /variables`, `GET /variables/{observationVariableDbId}`, `GET /results/trials`, `GET /trials/{trialDbId}/results`; all `brapi.phenotyping.read`                                       |
| registries   | contributes `ui.routes`, `ui.nav` (Variables in the section Explore), `authz.defaultRole`                                                                                                  |
| UI           | pages `/variables`, `/variables/:observationVariableDbId`                                                                                                                                  |
| jobs, events | none                                                                                                                                                                                       |
| public API   | `public.ts` exports the permission's name; no service yet                                                                                                                                  |

## BrAPI calls

| Call                                         | Kind     | Without it                                                                  |
| -------------------------------------------- | -------- | --------------------------------------------------------------------------- |
| `GET variables`                              | required | the module is unavailable                                                   |
| `GET observationunits`                       | required | the module is unavailable                                                   |
| `GET observations`                           | required | the module is unavailable                                                   |
| `POST search/observationunits`               | optional | nothing hides: the units are read with `GET observationunits?studyDbId=`    |
| `POST search/observations`                   | optional | nothing hides: the observations are read with `GET observations?studyDbId=` |
| `GET variables/{observationVariableDbId}`    | optional | the variable page reads `GET variables?observationVariableDbId=`            |
| `GET observationunits/{observationUnitDbId}` | optional | (the unit page, PR 3) reads the filtered list                               |
| `GET observationlevels`                      | optional | (the level filter, PR 2) orders levels by `levelOrder` or name              |

## The trial results

`GET /trials/{trialDbId}/results` reads the trial's studies (all, or `f.study`, at most 20), each with one request shape: its units, then its observations, `POST search/*` when offered, in pages of 10,000 (`brapi.client`'s `pageSizes`). Before the remaining pages are read, the first pages give each study's size. A view over 50 BrAPI calls or `resultsLimit` observations is refused as `409 results-too-large`, with each study's units, observations and calls, so the page can offer fewer studies. It is never cut.

Everything else runs on the parsed frames and costs no call: the level (one at a time; default the one with the most units), the location and season facets, `rows=units|germplasm` (the mean of a germplasm's units across the chosen studies), the variables shown (`cols`, default the first 12 by name), sorting by type with missing values last, and paging (at most 100).

One value per unit and variable (`agg`): `last` (default), `first`, `mean`, `max`, `min` (numerical variables; other types fall back to `last` and the column says so), or `at` with a day. An observation without a valid timestamp counts as the earliest; several values at the same moment give their mean (numerical) or the smallest `observationDbId`, and the cell says so. Values are parsed by the scale's data type: a number has `.` as its decimal mark, and `NA` or `1,5` is shown as written and is not a number.

The views read only through `ResultsSource` (`service/source.ts`), so that M6's phenotype index can replace the live reads without changing them.

Errors: a busy BrAPI server is `503` with `Retry-After` (`brapi-busy`), a failing one `502` (`brapi-unavailable`), a trial or variable the server does not have `404`, a view over the bounds `409` (`results-too-large`), more variables than `variableLimit` `409` (`brapi-list-too-large`). Never a 500.

## The variables

The list reads `GET variables` whole (pages of 1,000, remembered for 30 s), with the facets data type, trait class and crop, free text over the names and synonyms, and sorting. The page shows the variable, its trait, method and scale (with the categories of an ordinal or nominal scale, in order) and the ontology references as the server gives them. A PUI or URL is a link only for `http(s)` and DOIs (`linkOf` of `brapi.client`); descriptions keep their line breaks and are never Markdown.

## Tests

- `service/values.test.ts`, `service/aggregate.test.ts`: parsing by data type and the aggregation of time series, table-driven with known answers.
- `service/source.test.ts`: the reads per study, the bounds on calls, observations and studies (refused after the first pages, listing each study), and the memo.
- `ui/ui.test.ts`: the two halves of the pages agree, each behind the declared permission; every text in English and German.
- `apps/server/src/brapi-phenotyping-routes.test.ts`: the variables and the trial results against `minimal` and `mira-0.6.0` (contract), `POST search/*` or the filtered `GET`, levels, germplasm means, the bound (409), 403 and 401 on every route, 422 for invalid input, each required call switched off makes the module disappear, the single-item call switched off, busy and failing servers.
