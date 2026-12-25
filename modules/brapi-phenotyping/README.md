# brapi.phenotyping

The observation variables of the BrAPI server and the results of its trials: the variable list and page, and the trial results (units or germplasm × variables, one value per unit and variable from its time series), read study by study within the bounds of one view. Design and decisions: [DivPortal ADR-0009](../../docs/adr/0009-brapi-phenotyping.md).

Status: M5 in progress. Done: the variables, the trial results with distributions, the trait summary, the observation unit page, the germplasm section and the registry `variable.section` and selection. The home page widgets follow.

## Manifest

| Part         | Value                                                                                                                                                                                                                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id           | `brapi.phenotyping`                                                                                                                                                                                                                                                                                                                                                 |
| tables       | none: everything it shows is read through `brapi.client`, whose cache keeps it; a parsed frame per study is remembered in memory for 60 s                                                                                                                                                                                                                           |
| dependencies | `brapi.client` (every BrAPI read), `core.authz` (permission checks), `brapi.core` (trials, studies, locations and seasons through its public service `explore`); optional: `core.ui-shell`                                                                                                                                                                          |
| BrAPI calls  | requires `GET variables`, `GET observationunits`, `GET observations`; five optional calls ([below](#brapi-calls))                                                                                                                                                                                                                                                   |
| permissions  | `brapi.phenotyping.read` (see variables, trial results and observation units); the role `user` holds it by default (`authz.defaultRole`), Admin holds every permission                                                                                                                                                                                              |
| settings     | `resultsLimit` (observations per results view, default 200,000, at most 1,000,000), `variableLimit` (variables in the list, default 5,000)                                                                                                                                                                                                                          |
| routes       | `GET /variables`, `GET /variables/{observationVariableDbId}`, `GET /results/trials`, `GET /trials/{trialDbId}/results`, `GET /trials/{trialDbId}/results/variables/{observationVariableDbId}`, `GET /studies/{studyDbId}/trait-summary`, `GET /observationunits/{observationUnitDbId}`, `GET /germplasm/{germplasmDbId}/observations`; all `brapi.phenotyping.read` |
| registries   | declares `variable.section` ([below](#the-registry-variablesection)); contributes `ui.routes`, `ui.nav` (Trial results and Variables in the section Explore), `authz.defaultRole`, `study.section` ("Trait summary", order 15, between brapi.core's two sections), `germplasm.section` ("Observations of this germplasm", order 30, after brapi.germplasm's own)    |
| UI           | pages `/variables`, `/variables/:observationVariableDbId`, `/trials/results`, `/trials/:trialDbId/results`, `/trials/:trialDbId/results/variables/:observationVariableDbId`, `/observationunits/:observationUnitDbId`; widgets `brapi-phenotyping-trait-summary` (its study section) and `brapi-phenotyping-germplasm-observations` (its germplasm section)         |
| jobs, events | none                                                                                                                                                                                                                                                                                                                                                                |
| public API   | `public.ts` exports the permission's name; no service yet                                                                                                                                                                                                                                                                                                           |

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

Links to germplasm pages are given only while brapi.germplasm is on (`germplasmPages` in the answer); without it the names are plain text.

Each row carries its germplasm's `germplasmPUI` while brapi.germplasm is on (one cached `search/germplasm` per 1,000 germplasm): `null` when the germplasm has none, absent when it could not be asked. With `keys=all` the answer adds `keys`: every matching germplasm once (at most 5,000) and their count, for "select all" (ADR-0009, section 7). The distribution's extremes carry their PUIs the same way.

## Distributions and the trait summary

`GET /trials/{trialDbId}/results/variables/{observationVariableDbId}` takes the same filters and `agg` as the results, plus `by=study|location` and `n` (1–100, default 10). A numerical variable gives its summary statistics (n, mean, sd, min, quartiles by Hyndman–Fan type 7, max, missing and values that are not numbers), a histogram (Sturges' rule, at most 30 bins, integer-wide bins for integers), a box plot per study or location (Tukey's whiskers at 1.5 IQR, outliers named by unit and germplasm), the top and bottom `n` germplasm by their mean (competition ranking: ties at place `n` are all kept), and the mean per group and of the extreme germplasm per day (`overTime`, from `observationTimeStamp`). An ordinal or nominal variable gives its categories in the scale's order, a date variable its first, median and last day. A variable not observed at the chosen level is `422`. The page highlights the bins and boxes of the top accessions.

`GET /studies/{studyDbId}/trait-summary` backs the study page's section "Trait summary": per variable observed in the study, the units with a value and, for a numerical one, its summary of the latest value per unit.

The views read only through `ResultsSource` (`service/source.ts`), so that M6's phenotype index can replace the live reads without changing them.

Errors: a busy BrAPI server is `503` with `Retry-After` (`brapi-busy`), a failing one `502` (`brapi-unavailable`), a trial or variable the server does not have `404`, a view over the bounds `409` (`results-too-large`), more variables than `variableLimit` `409` (`brapi-list-too-large`). Never a 500.

## The observation unit page

`GET /observationunits/{observationUnitDbId}` reads the unit (`observationunits/{observationUnitDbId}` when offered, else the filtered list) and its observations (`search/observations` or the filtered GET by `observationUnitDbIds`). It answers the unit's study, trial and location (through brapi.core), its germplasm with its PUI (through brapi.germplasm when present: no PUI to ask for without it, and `null` when the germplasm has none), its seed lot and treatments, its position (x and y with their types, entry type, and a map point from `observationUnitPosition.geoCoordinates`), its levels (its own first, then the relationships by `levelOrder`, linked to their units where the server names them), and per variable its observations sorted by time. The page draws a time series as a line chart with its table, and the results table links each unit to it.

## The germplasm section

`GET /germplasm/{germplasmDbId}/observations` backs the section "Observations of this germplasm" on brapi.germplasm's page. It reads the germplasm's units and observations (filtered by `germplasmDbIds`, the searches when offered) and groups them per study, the units' own level and variable: the units with a value, the days with a value, for a numerical variable the mean, min and max of the latest value per unit, and per day the mean over the units' values that day. Units of different levels are never averaged together. A numerical variable observed on several days gets a line chart, one line per study. The first page of observations says how many there are: above the setting `resultsLimit` or 50 calls the route answers `409 germplasm-observations-too-large`. brapi.germplasm is an optional peer: without it the section's entry is skipped.

## Selection

The results table, the distribution's extremes and the germplasm section select germplasm into the tab's selection (ui-kit's `sharedSelection`, ADR-0009, section 7): by PUI with the DbId beside it, at most 5,000, with where each was selected (the trial, the studies, the variable, the aggregation and the rank). A row without germplasm has no checkbox. "Select all N matching" reads the results once more with `keys=all`. The bar under the results and the extremes copies the PUIs and downloads a CSV. Units are not selectable; M7's collections take the germplasm. Selecting a histogram bar or a box plot outlier is in the backlog.

## The registry `variable.section`

Modules add sections to the variable page through `variable.section`: the same entries as `study.section` and `germplasm.section` (`id`, `order`, `label`, `permission`, `component`, optional `brapi`; the code is shared in `@divportal/contracts/sections`). The component receives `UiSectionProps<VariableContext>` (`observationVariableDbId`, `observationVariableName`), exported from `public.ts` with `VARIABLE_SECTION_REGISTRY`. `GET /variables/{observationVariableDbId}` answers the sections the caller sees: the contributing module is on, its permission is held and every call of its `brapi` list is offered. brapi.phenotyping has no section of its own there in M5; the fixture module `test.variable-section` (stack `brapi`) shows one.

## The variables

The list reads `GET variables` whole (pages of 1,000, remembered for 30 s), with the facets data type, trait class and crop, free text over the names and synonyms, and sorting. The page shows the variable, its trait, method and scale (with the categories of an ordinal or nominal scale, in order) and the ontology references as the server gives them. A PUI or URL is a link only for `http(s)` and DOIs (`linkOf` of `brapi.client`); descriptions keep their line breaks and are never Markdown.

## Tests

- `service/values.test.ts`, `service/aggregate.test.ts`: parsing by data type and the aggregation of time series, table-driven with known answers.
- `service/statistics.test.ts`: quantiles, summaries, histogram binning, box plots and the extremes with ties and missing values, table-driven with known answers.
- `service/source.test.ts`: the reads per study, the bounds on calls, observations and studies (refused after the first pages, listing each study), and the memo.
- `ui/ui.test.ts`: the two halves of the pages agree, each behind the declared permission; every text in English and German.
- `apps/server/src/brapi-phenotyping-routes.test.ts`: the variables and the trial results against `minimal` and `mira-0.6.0` (contract), `POST search/*` or the filtered `GET`, levels, germplasm means, the bound (409), the distribution (summary, histogram, ties at place 10, categories, dates, series over time), the trait summary, 403 and 401 on every route, 422 for invalid input, each required call switched off makes the module disappear, the single-item call switched off, busy and failing servers.
