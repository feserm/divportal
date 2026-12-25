# ADR-0009: `brapi.phenotyping`, variables, trial results, distributions and the observation unit

- Status: accepted (2026-12-23), with the maintainer's answers below
- Date: 2026-12-23
- Milestone: M5

## Context

M5 lets a researcher look at the results of a trial and spot something interesting (`docs/implementation.md`, M5):

- variables, as a list and a detail page;
- a trial results view (units × variables, with filters);
- per variable, a distribution, summary statistics and the extreme accessions;
- an observation unit page;
- selection from any table or plot, ready for collections (M7).

It must answer in under 3 s from cache, and no user action may cost more than 50 BrAPI calls (plan, section 6).

M5 is the first module whose data is large. Germplasm and studies are counted in hundreds. Observations are counted in hundreds of thousands, and on MIRA they are time series. Everything of ADR-0005 and ADR-0006 still holds:

- one shared token, with a budget of 50 requests per minute;
- code against BrAPI 2.1;
- every server string is untrusted;
- the problem mapping never answers 500.

### What BrAPI 2.1, MIRA 0.6.0 and the BrAPI test server give

These were checked against the vendored specification and, read-only, against MIRA 0.6.0 (the ARC of the recorded set) and `https://test-server.brapi.org/brapi/v2` (token `XXXX`) on 2026-12-23.

**The specification**

- **Reads.** `GET observationunits` and `GET observations` take one value per filter:
  - `studyDbId`, `trialDbId`, `germplasmDbId`, `observationUnitDbId`, `seasonDbId`;
  - the level filters (`observationUnitLevelName`, …);
  - `observationTimeStampRangeStart`/`End` (observations only).
- **Searches.** `POST search/observationunits` and `POST search/observations` take lists of the same filters.
- **Embedded observations.** `observationunits` has `includeObservations`, which the specification itself marks "at your own risk: large, unpaginated lists".
- **Table calls.** `observations/table` and `observationunits/table` answer a wide table with one column per variable.
- **Scales.** A `Scale.dataType` is one of **seven** values: `Numerical`, `Ordinal`, `Nominal`, `Code`, `Date`, `Duration`, `Text`. `validValues` has `minimumValue`/`maximumValue` (strings) and `categories` (`{ value, label }`).
- **Ontology references.** `ontologyReference` (`ontologyName`, `version`, `documentationLinks`) sits on the variable, the trait, the method and the scale.
- **Positions.** `ObservationUnitPosition` has:
  - `entryType` (`CHECK`, `TEST`, `FILLER`);
  - `positionCoordinateX`/`Y` with their types;
  - `geoCoordinates` (GeoJSON);
  - `observationLevel`;
  - `observationLevelRelationships` (`levelName`, `levelCode`, `levelOrder`, optional `observationUnitDbId`).

**MIRA 0.6.0**

- **Calls.** MIRA offers `variables`, `variables/{observationVariableDbId}`, `observationunits` and `observations` (`GET`), `observations/{observationDbId}`, `search/observationunits` and `search/observations`.
- **Calls it lacks:** `search/variables`, `observations/table`, `observationunits/{observationUnitDbId}`, `observationlevels` and `seasons`.
- **Search** answers `200` synchronously and honours `page`/`pageSize` in the body.
- **Size.** 1 trial, 7 studies, 1,155 units, **102,491 observations**. The largest study (`Phenosphere 2016 Simulation Trial`) has 275 units and **31,607 observations**. The others have 110–275 units and 5,079–24,258 observations each.
- **Units.** Every unit is at level `Plant`, with the relationships `plant` and `rep`. There is **no `block`, no `plot` and no `entryType`**. In the largest study, 11 germplasm × 5 reps × 5 plants form a balanced design. The recorded set has unbalanced reps (1–4).
- **Time series.** Every observation has an `observationTimeStamp`. A unit and variable have 1–34 time points (29 on average) between 2019-12-09 and 2020-04-23 in the largest study. **No observation has a `season`**, and every study's `seasons` is empty. The time-range filter works (`2020-01` gives 6,636 of the 31,607).
- **Variables.** There are 4:
  - three are `Numerical` (`Plant_Height` in cm, `Growth.Stage`, `V_Stage`);
  - `Tassel` is `Nominal`, with the single category `tassel`. Each observation records that a tassel was seen on that day.
  - No `ontologyReference` is given, but two traits have a `traitPUI` such as `https://bioregistry.io/TO:0000207`.
- **Page size.** MIRA answers any page size, up to a whole study in one answer. One observation is about 690 bytes of JSON and 64 bytes gzipped. A page of 10,000 takes about 1 s and is 6.9 MB, or 640 kB gzipped.
- **`includeObservations=true`** works and embeds about 112 observations per unit.

**The BrAPI test server**

- **Calls.** It offers every call above, plus `search/variables`, `observationlevels` (`field`, `rep`, `block`, `plot`), `seasons` and both table calls.
- **Data.** It holds very little phenotyping data: 4 variables, and 3 units with 4 observations, all in `study1`. It answers the same without a token.
- **Units** are `plot`s with `block`, `rep` and `field` relationships, `levelOrder` and `entryType: TEST`.
- **Observations** carry a `season` object.
- **Variables** have `ontologyReference`, and one `Code` scale has categories.
- **Data oddities**, which are not disagreements with the specification:
  - two observations of one unit and variable have **the same timestamp and different values** (10 and 20);
  - its `geoCoordinates` are written latitude first (`[42.44, -76.46]` for Ithaca), where GeoJSON puts longitude first;
  - `validValues` carries extra `min`/`max` numbers;
  - `observations/table?studyDbId=study1` answers **an empty table**.
- **No disagreement between BrAPI 2.1 and either server** was found for the calls M5 uses.

## Decision

### 1. The module's BrAPI declaration

| Call                                         | Kind     | Used for                                                 | Without it                                                                            |
| -------------------------------------------- | -------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET variables`                              | required | the variable list, the column headers, scales and units  | the module is unavailable                                                             |
| `GET observationunits`                       | required | the units of a study (rows, levels, germplasm, position) | the module is unavailable                                                             |
| `GET observations`                           | required | the values of a study, a unit or a germplasm             | the module is unavailable                                                             |
| `POST search/observationunits`               | optional | the same reads, preferred when offered (BrAPI rule 5)    | nothing hides: a filtered `GET`                                                       |
| `POST search/observations`                   | optional | the same reads, preferred when offered                   | nothing hides: a filtered `GET`                                                       |
| `GET variables/{observationVariableDbId}`    | optional | the variable page reads one variable                     | nothing hides: `variables?observationVariableDbId=` (`readOne`)                       |
| `GET observationunits/{observationUnitDbId}` | optional | the unit page reads one unit                             | nothing hides: `observationunits?observationUnitDbId=`                                |
| `GET observationlevels`                      | optional | the order of levels in the level filter and the columns  | nothing hides: the order comes from `levelOrder` when the units give it, else by name |

- **Required are the `GET` forms.** The manifest has no "one of these calls", and the `GET` forms are what every server with this data offers. The searches are preferred when offered (CLAUDE.md, BrAPI rule 5), and `brapi.client`'s `search()` makes that choice, with the `202` pattern.
  - Every read in M5 filters by one study, one unit or one germplasm, so the `GET` fallback never meets a list.
  - The plan's "built from `search/observationunits` and `search/observations`" holds wherever the server offers them, which includes MIRA.
- **Not declared:**
  - `observations/table` and `observationunits/table`: their wide table has one cell per unit and variable, so it does not say how a time series collapses. MIRA lacks them, and the test server answers an empty table.
  - `search/variables`: the variable list is read whole, and no list filter is needed.
  - `seasons`: season names come from the observation's own `season` object, else from `brapi.core`'s service (below).
  - `includeObservations`: the specification warns against it, and the unit and observation reads would no longer share their cache.
- **`brapi.core` is a required dependency.**
  - The results view belongs to a trial and its studies: names, locations, seasons and links to the study page.
  - Units without studies make no sense, and every server that has observations has studies.
  - `brapi.core` gains a **public service**: the trials with their studies, and a study's name, location and season names, read from its catalogue and its 30 s memo.
  - So `brapi.phenotyping` declares no `studies`, `trials` or `seasons` call, and two modules never read the same list in two shapes.
  - The cost is that a server without `studytypes` (required by `brapi.core`) loses phenotyping too. Every server checked offers it.
- **`brapi.germplasm` is an optional dependency**, as `brapi.core` is for `brapi.germplasm`.
  - With it on, germplasm names link to their pages, and the **PUIs** come from a new public service of `brapi.germplasm`, `puisOf(germplasmDbIds)`. It is the batch `POST search/germplasm` that its section "Germplasm in this study" already makes: one call per 1,000 germplasm, cached.
  - Without it, names are text and selections carry DbIds without PUIs (section 7).
  - Units carry `germplasmDbId` and `germplasmName`, but no PUI.

### 2. Volume and the budget

**The unit of reading is the study.** A results view reads, for each of its studies:

1. the units, with `search/observationunits { studyDbIds: [id] }` (else the `GET`);
2. the observations, with `search/observations { studyDbIds: [id] }` (else the `GET`), in pages.

One request shape per study means that the study page's section, the trial view and a second user all share `brapi.client`'s cache.

- **Rejected: one read per trial** (`observations?trialDbId=`). It would be one paged read instead of one per study. But it shares no cache with the study sections, and a subset of studies would still read the whole trial.
- **Rejected: `includeObservations`** (above).
- **This is not a loop of live calls in the sense of BrAPI rule 6.** Every call returns rows the view shows, and the number of studies is bounded. Looping per unit or per germplasm would be such a loop, and nothing here does it.

**Page size: a change to `brapi.client`.** At today's page size of 1,000, MIRA's largest study costs 32 calls for its observations. At 50 per minute that is about 35 s cold, and the whole trial (106 pages) is over the 50-call budget.

- `brapi.client`'s setting `pageSize` becomes a **per-entity map**, like `cacheTtlSeconds`: `{ default: 1000, observations: 10000, observationunits: 10000 }`, each between 1 and 10,000.
- The client also learns a server's cap. When `metadata.pagination.pageSize` is smaller than the size asked for, the following pages use the server's size, and the "short page ends the read" rule compares with it. A server that caps silently and gives no `totalPages` can then never end a read early.
- A 10,000-row page of MIRA is 640 kB gzipped, under the cache's 8 MiB bound for one entry.
- The maintainer accepted this (answer 1).

**The bounds of one view.** Each bound is checked before the expensive part, and nothing is ever cut silently:

| Bound                                          | Value                                                                                                         | Above it                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| studies per view                               | 20                                                                                                            | 422 `too-many-studies`; the study filter asks for fewer                                                                                                                      |
| BrAPI calls per view                           | 50 (plan, section 6), counted from each study's first page (`totalCount`) before the remaining pages are read | 409 `results-too-large` with the units, observations and calls per study; the page says which studies fit and offers to narrow the study filter. The first pages stay cached |
| observations per view (setting `resultsLimit`) | 200,000 (at most 1,000,000)                                                                                   | the same 409                                                                                                                                                                 |

**The order of a read:**

1. the units of every chosen study (1 call each at 10,000 per page);
2. the first page of observations of every study;
3. the predicted total, refused when it is over a bound;
4. the remaining pages.

**Aggregation (section 3)** runs in the module. Observations are not sent to BrAPI with a time range, so every aggregation mode reads the same cached pages.

**What is cached where:**

- **`brapi.client`'s Postgres cache** holds the raw pages (shared, `cacheTtlSeconds.observations`, default 1 h).
- **An in-process memo** holds the **compact frame of a study**, built page by page, so that at most one page of raw objects is in memory at once. The frame has:
  - the units (id, name, germplasm, study, location, level, relationships, position);
  - the variables seen;
  - per unit and variable, the time series as typed arrays (timestamps, numeric values, or indexes into a string table).
- The memo lives for **60 s** and holds at most 500,000 observations across studies (least recently used goes first). It is a memo of the cache, like `brapi.core`'s 30 s memo, not a second cache.
- **Single flight** per study: two requests for one study build one frame.
- Sorting, paging, filters, aggregation modes and statistics all run on the frame and cost no call.

**The switch to M6.** The views read only through one interface, `ResultsSource`:

```ts
interface ResultsSource {
  frame(studyDbIds: string[], signal): Promise<StudyFrame[]>; // or a `ResultsTooLarge` refusal
  unit(observationUnitDbId): Promise<UnitWithObservations | null>;
  ofGermplasm(germplasmDbId): Promise<StudyFrame[]>;
}
```

M5 implements it with live reads through `brapi.client`. M6's `phenotyping.index` implements the same interface from its tables, and the module picks the index when it is on and has harvested the study. The views, statistics and routes do not change, and the bounds then apply only to the live source.

**Calls of one results view on MIRA** (cold means an empty cache; warm means within the cache lifetime):

| View                                       | Cold, pages of 1,000                                               | Cold, pages of 10,000           | Warm |
| ------------------------------------------ | ------------------------------------------------------------------ | ------------------------------- | ---- |
| the largest study (275 units, 31,607 obs.) | studies + trials 2, variables 1, units 1, obs. 32, PUIs 1 = **37** | 2 + 1 + 1 + **4** + 1 = **9**   | 0    |
| the whole trial (7 studies, 102,491 obs.)  | obs. alone 106: **refused** (409) after 7 + 7 calls                | 2 + 1 + 7 + **14** + 1 = **25** | 0    |

- **Cold time** at 50 per minute (burst 5) is about 10 s for the largest study and 30 s for the whole trial. The plan's 3 s holds **from cache**.
- A cold read shows "Reading the results from the BrAPI server" in place of the table (the loader streams), never a blank page.

### 3. The trial results view

**Address:** `/trials/:trialDbId/results`. Its menu entry is "Trial results" under Explore: a list of trials with their studies, from `brapi.core`'s service. The study page's section links to the view with that study chosen.

**Scope:** the studies of one trial, all by default, narrowed by the study filter before reading. A view never mixes trials.

**Filters**, in the address and built with `href()`:

| Parameter                                 | Applied        | Values                                                                                                                                              |
| ----------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `f.study` (repeatable)                    | before reading | the trial's studies (at most 20)                                                                                                                    |
| `f.location`, `f.season` (repeatable)     | on the frame   | from the units (`locationDbId`), and from the observation's `season` else the study's `seasons`; a facet with no values hides (MIRA has no seasons) |
| `level`                                   | on the frame   | one observation level (`levelName` as written); default: the level with the most units. Units of two levels are never mixed in one table            |
| `rows`                                    | —              | `units` (default) or `germplasm` (one row per germplasm, the mean of its units)                                                                     |
| `agg`, `at`                               | on the frame   | the time aggregation (below)                                                                                                                        |
| `cols` (repeatable)                       | —              | the variables shown as columns; default the first 12 by name; all are reachable                                                                     |
| `sort`, `dir`, `page`, `pageSize` (≤ 100) | on the frame   | any column; values sort by type, missing last, ties by unit or germplasm name and then DbId                                                         |

- **Paging and sorting are done in the module's route**, over the frame, as in `brapi.core`. The browser never receives the whole set.
- Facet counts come from the frame, like `brapi.core`'s facets, with `Facets` and the `b64:` form for values outside the address pattern.

**Time series: one value per unit and variable** (the cell). `agg` is one of:

| `agg`                       | Cell                                             | Data types  |
| --------------------------- | ------------------------------------------------ | ----------- |
| `last` (default)            | the value with the latest `observationTimeStamp` | all         |
| `first`                     | the earliest                                     | all         |
| `mean`                      | the mean of all values                           | `Numerical` |
| `max`, `min`                | the largest and the smallest                     | `Numerical` |
| `at` (with `at=YYYY-MM-DD`) | the latest value on or before that day (UTC)     | all         |

- **Missing and broken timestamps.** An observation without a timestamp, or with one that does not parse as ISO 8601, counts as earlier than every timestamped one.
- **Several values at the same moment** (the test server's 10 and 20):
  - `Numerical`: their mean;
  - other types: the value of the smallest `observationDbId`.
  - Either way the cell is marked "several values at this time".
- **Modes that do not fit a type.** `mean`, `max` and `min` on a non-numerical variable fall back to `last`, and the column header says so.
- **The cell shows the number of time points** ("29 values"). The unit page shows the series itself.
- **Why `last` by default.** For MIRA's growth variables (height, stages), the last value is the final state. A day chosen with `at` compares units at one moment. `Tassel`'s informative value is the day a tassel was first seen, which is a derived trait (backlog).

**Values by data type:**

| Type               | Parsed as                                                                                                                                            | Sorted                                       | Distribution                                    | Extremes |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------- | -------- |
| `Numerical`        | a decimal number (`.` decimal, optional exponent); anything else (`NA`, `1,5`, empty) is "not a number", shown as written and left out of statistics | numerically                                  | histogram, box plots, statistics                | yes      |
| `Ordinal`          | a category of `validValues.categories`, in the scale's order                                                                                         | by the scale's order; values outside it last | counts per category (bars), the median category | no       |
| `Nominal`, `Code`  | a category; values outside the scale are shown and marked "not in the scale"                                                                         | by label                                     | counts per category (bars)                      | no       |
| `Date`             | an ISO 8601 date                                                                                                                                     | chronologically                              | first, median, last date (no chart in M5)       | no       |
| `Duration`, `Text` | text                                                                                                                                                 | by code point                                | none                                            | no       |

- A **category label** is shown with its value (`G001 · Green 001`).
- A variable without a scale, or with an unknown `dataType`, is `Text`.

### 4. Distributions and statistics

**Route:** `…/results/variables/{observationVariableDbId}`. It takes the view's filters, `by=study|location` and `n`. The values are the **cells** of the units in the filtered set at the chosen level, one per unit.

**Summary statistics** (`Numerical`), overall and per group, in one pure function with table-driven tests and known answers:

- `n`: cells with a number;
- `missing`: units without a cell;
- `notNumeric`: cells that do not parse;
- `mean`;
- `sd`: the sample standard deviation (n − 1), none for n < 2;
- `min`, `q1`, `median`, `q3`, `max`.

**Quantiles use Hyndman and Fan's type 7**: linear interpolation at `h = (n − 1)·p`. It is the default of R, NumPy and spreadsheets' `QUARTILE.INC`, so a researcher can check a number elsewhere. Tests include n = 1, 2 and 4, even and odd n, and ties.

**The histogram.** **Sturges' rule**: `k = ⌈log₂ n⌉ + 1` equal-width bins over `[min, max]`, at most 30.

- Bins are left-closed, and the last one is closed on both ends.
- When all values are equal, there is one bin.
- When the values are integers and `max − min + 1 ≤ k`, there is one bin per integer, so a stage count is not split into fractions.
- Labels are the bin edges, formatted to the scale's `decimalPlaces` when given.
- It is drawn with the adapter's `bar` type, and the tests have known answers.

**Box plots:** a new chart type in ui-kit's adapter (section 7 of the consequences), one box per study or location.

- Whiskers follow **Tukey**: to the most extreme value within 1.5 × IQR of the box.
- Values beyond the whiskers are **outliers**, drawn as single points and labelled with their unit and germplasm in the tooltip.
- The table alternative has one row per group: n, min, q1, median, q3, max and the outliers.
- The keyboard steps through the boxes like categories.

**Over time** (maintainer's answer 5). The variable view also has a **line chart** of the variable over time, for a `Numerical` variable with more than one observation date.

- Categories are the observation days (UTC).
- One line per study or location (the view's `by`): the mean of that day's raw observations of the units in the filtered set.
- One more line for each germplasm among the extremes or in the selection, at most 10: the mean over its units per day.
- The table alternative has the same numbers, one row per day.
- This chart reads the raw time series in the frame, not the cells, so it is the same whatever the `agg` mode.

**Means per germplasm.** The arithmetic mean of a germplasm's unit cells in the filtered set, across the chosen studies, with n units and the number of studies. `rows=germplasm` and the extremes use it. Its label says "mean of units (raw)", because pooling studies ignores environment effects.

**BLUEs are not in M5. They get a milestone of their own** (maintainer's answer 2).

- MIRA's units carry `rep` but no `block`. Its largest study is balanced in rep, so the model below is possible there, and the plan's risk "units lack rep and block" is only half real.
- **The model** (agreed now, for the BLUE milestone's ADR):
  - per study: value = germplasm (fixed) + rep (random) [+ block within rep (random), when present] + error, fitted by REML;
  - across studies: + study (fixed) and rep within study (random).
- **Where it runs:** on the SLURM cluster next to DivPortal, through `slurmrestd`. A CWL workflow runs a Docker image with R and lme4, pinned by digest.
  - The input is only what the model needs: PUI, rep, block and value. Results come back as files and are stored in a table of DivPortal's own.
  - The cluster set-up the maintainer listed is in the backlog.
- This makes BLUEs asynchronous (a queue, then a job) and adds a compute integration close to M8's CloWM work. That is why they are a milestone of their own, not part of M5.
- M5 offers raw cells and means per germplasm, which the plan names as the modes that "still work".
- The unit page shows `rep` and `block` when present, so the design is visible.

**Extreme accessions.** The top and bottom `n` (default 10, 1–100) germplasm by their mean, for a `Numerical` variable.

- **Missing:** a germplasm without a number is left out and counted ("3 accessions have no value").
- **Ties:** standard competition ranking (1, 2, 2, 4). Every germplasm tied with the n-th is included, so the list may be longer than n and says so ("12 shown: a tie at place 10").
- **Highlighting.** The extremes are highlighted in the histogram (their bins) and in the box plots (their units). The highlight is Electric Lime, ADR-0008's highlight colour, used as an outline, never as a series. Each extreme is selectable (section 7).
- The tests have known answers, ties at the n-th place and missing values.

### 5. Variables

- **The list,** `/variables`, reads `GET variables` whole (pages of 1,000, cached), filtered and paged in the module like `brapi.core`'s catalogue.
  - It is bounded by a setting `variableLimit` (default 5,000). Above it, the problem is `brapi-list-too-large`, as in `brapi.core`.
  - Facets: data type, trait class, crop.
  - Free text over the names of the variable, trait, method and scale, and the synonyms.
- **The detail page,** `/variables/:observationVariableDbId` (`readOne`). It shows:
  - **variable:** name, PUI, synonyms, crop, growth stage, context of use, institution, scientist, status, documentation link;
  - **trait:** name, class, description, entity, attribute, abbreviations, PUIs;
  - **method:** name, class, description, formula, bibliographical reference;
  - **scale:** name, data type, units, decimal places, minimum and maximum, and the categories as a table of value and label, in the scale's order.
- **Ontology references** of the variable, trait, method and scale: ontology name and version, and each `documentationLinks` entry. They are shown exactly as the server gives them.
- **Links.** A PUI or URL becomes a link **only** for `http(s)` addresses and DOIs (`doi:10.…`, `10.…`): `brapi.germplasm`'s `linkOf()` rule.
  - That rule moves into `brapi.client`'s `public.ts`, beside `readOne`, so that both modules use it. It is the same move as ADR-0006's helpers.
  - Everything else (`TO:0000207`, `urn:`, `javascript:`) is text.
  - MIRA's `traitPUI` (`https://bioregistry.io/TO:…`) becomes a link. MIRA gives no `ontologyReference`, so that part is absent there.
- Strings are rendered escaped. Descriptions are plain text with `white-space: pre-line`, never Markdown.

### 6. The observation unit page

`/observationunits/:observationUnitDbId` reads:

- the unit (`readOne`: the single-item call, else the filtered list);
- its observations (`observations?observationUnitDbId=`, through search when offered; MIRA has about 112 per unit);
- its germplasm's PUI (`puisOf`).

That is **2–3 calls cold**, and 0 warm.

The page shows:

- **Identity:** name, PUI, study, trial and location (links to `brapi.core`'s pages), germplasm, `seedLot`, `treatments` (factor and modality).
- **Position:**
  - X and Y with their types;
  - `entryType`;
  - `geoCoordinates` on `PlaceMap` when `pointOf()` accepts them, shown as given (DivPortal does not correct data: the test server's swapped order lands elsewhere).
- **Level relationships:** a table of level, code and order, sorted by `levelOrder`, else as given. The unit's own level comes first. A relationship with an `observationUnitDbId` links to that unit's page. Nothing assumes `rep`, `block` or `plot` exist.
- **Observations:** one block per variable.
  - With several time points: a **line chart** (`line` type; categories are the dates; one chart per variable, because units differ). Below it, the table of time, value, season and collector, the collector replaced by the recorder for recorded sets.
  - With one time point: the value.
- **Germplasm:**
  - its name links to `/germplasm/<germplasmDbId>` while `brapi.germplasm` is on;
  - its PUI links to `/germplasm/pui?id=` (`germplasmPuiPath`), which resolves by PUI and so survives a change of DbIds;
  - without a PUI: "no PUI".

### 7. Selection

- **A selection model in ui-kit**, `selection.ts` (pure, table-driven tests), with a Svelte store wrapper. It offers `add`, `remove`, `toggle`, `has`, `clear`, `size`, `items` and a `max`.
  - **`DataTable`** gains optional selectable rows: a checkbox column, Space on a focused row toggles it, "select this page" and "select all N matching".
  - The "all matching" keys come from the route, at most the model's `max`.
  - **`Chart`** gains a `select` for bars and points (the category, and the point within it) and a `highlight` set drawn as an outline. A histogram bin selects the germplasm of its units. A box plot outlier selects its germplasm.
- **The unit of selection is the germplasm** (BrAPI rule 7): `{ germplasmPUI | null, germplasmDbId, germplasmName, source }`.
  - The PUI is the key when present, and the DbId is kept beside it.
  - A germplasm without a PUI (6 of 11 on MIRA) is kept by its DbId and marked. M7's ADR decides whether a collection accepts it (backlog, M4).
  - `source` records where it was selected: trial, studies, variable, aggregation and the rank when it came from the extremes. This is the provenance that M7's collection page shows.
  - Units are not selectable: collections hold germplasm.
- **Where it lives:** `sessionStorage`, under a key with the instance's base path. It survives navigation and a reload, belongs to one tab, and is gone when the tab closes.
  - It is not in the address, because it is too large and would leak into bookmarks and referers.
  - It is not on the server: M7 makes it durable.
  - At most **5,000 germplasm** (about 0.75 MB); adding beyond that is refused with a message.
- **In M5:** a selection bar on the results, distribution and germplasm-section views. It shows the count, the list, "remove", "clear", "copy PUIs" (the clipboard pattern of ADR-0006) and **"Download CSV"** (maintainer's answer 9).
  - The CSV has the columns PUI, DbId, name and source. It is made in the browser with ui-kit's `saveBlob`, and cells that start with `=`, `+`, `-` or `@` are prefixed with `'` so that a spreadsheet does not run them as formulas.
  - **M7 consumes `selection.items()`** through its `collection.source` registry, which adds "Add to collection" to the bar. M5 builds no collection and declares no `collection.source`.

### 8. Registries

| Contribution                     | Registry            | Order | Shows                                                                                                                                                                                                                                                                             | Calls (cold)                                                                      |
| -------------------------------- | ------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| "Trait summary"                  | `study.section`     | 15    | per variable observed in the study: n units, and for numerical ones mean, sd, min, median, max (aggregation `last`); links to the variable page and to the trial results with this study                                                                                          | the study's frame: 2–5 on MIRA, shared with the view                              |
| "Observations of this germplasm" | `germplasm.section` | 30    | per study and variable: n units, time points, mean (`last`), min, max, and for a numerical variable with several dates a line chart (the mean over its units per day, one line per study) with its table; each row links to the trial results filtered to that study and variable | `observations?germplasmDbId=` and its units: 2 on MIRA (about 9,000 observations) |

- `brapi.core`'s "Variables observed" (order 10) stays unchanged. "Trait summary" shows the values, not the definitions.
  - Linking its names to the variable page would be an `if` on another module in `brapi.core`. That goes to the backlog for a registry of variable links, if wanted.
- Both sections declare `brapi: [GET observations]` in their entries. Since that call is required, the entries hide only with the module.
- **A registry of M5's own: `variable.section`** (maintainer's answer 10). It has the same entry shape as `study.section` and `germplasm.section` (`@divportal/contracts/sections`). Its component receives `UiSectionProps<VariableContext>` (`{ observationVariableDbId, observationVariableName }`), and `VariableContext` is exported from `public.ts`.
  - M5 contributes no section of its own to it.
  - A fixture module `test.variable-section` (beside `test.study-section` in `apps/server/src/testing/gating-fixture.ts`) contributes one, with its own permission and an optional call.
  - Its tests: the route hides it without the permission and without the call, and the E2E journey sees it on the variable page.
- The selection bar's actions come from M7's `collection.source`, not from a registry of M5.

### 9. Routes and permissions

One permission, **`brapi.phenotyping.read`** ("See variables, trial results and observation units"), on every route, page and menu entry. It goes to the role `user` through `authz.defaultRole`, and Admin holds it. Roles hide features, not data.

| Route                                                                              | Answer                                                                                                                              | 422 when                                                                                                                                                |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/internal/variables`                                                      | rows, total, facets                                                                                                                 | unknown facet or sort, `pageSize` > 100, text over 100 characters                                                                                       |
| `GET /api/internal/variables/{observationVariableDbId}`                            | the variable                                                                                                                        | DbId fails the path check or is over 200 characters                                                                                                     |
| `GET /api/internal/trials`                                                         | the trials with their studies (the entry page)                                                                                      | as `brapi.core`'s list                                                                                                                                  |
| `GET /api/internal/trials/{trialDbId}/results`                                     | the page of rows, columns, facets, level choices, the dates for `at`, and the selection keys when asked (`keys=all`, at most 5,000) | over 20 studies; a study not of this trial; unknown `agg`; `at` missing, malformed or without `agg=at`; unknown column, sort or level; `pageSize` > 100 |
| `GET /api/internal/trials/{trialDbId}/results/variables/{observationVariableDbId}` | statistics, histogram, boxes per group, extremes                                                                                    | the same, plus `by` other than `study` or `location`, `n` outside 1–100, a variable not in the frame                                                    |
| `GET /api/internal/observationunits/{observationUnitDbId}`                         | the unit, its relationships, observations per variable                                                                              | path check                                                                                                                                              |
| `GET /api/internal/studies/{studyDbId}/trait-summary`                              | the study section                                                                                                                   | path check                                                                                                                                              |
| `GET /api/internal/germplasm/{germplasmDbId}/observations`                         | the germplasm section                                                                                                               | path check                                                                                                                                              |

- **Tests:**
  - each route answers 401 without a session and 403 without the permission;
  - one 422 per route.
- **Rate limit:** the default group.
- **No public API (v1) route.**
- **Pages:** `/variables`, `/variables/:id`, `/trials/results` (the entry list), `/trials/:trialDbId/results`, `/observationunits/:id`.
  - The results and entry pages join `WIDE_PAGES` (backlog, "Wide pages").
  - Menu: "Trial results" and "Variables" under Explore.
  - Texts in English and German.

### 10. Errors

The same mapping as ADR-0005 and ADR-0006 (`asProblem`), never a 500 and never a body from the server:

| Case                                               | Answer                                                                        | The page shows                                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `busy` at any page of a read                       | 503 `brapi-busy`, `Retry-After`                                               | "The BrAPI server is busy. Try again in N seconds." The pages already read stay cached, so "Try again" continues where it stopped |
| `http`, `timeout`, `network`, … at any page        | 502 `brapi-unavailable`, with the kind                                        | "The BrAPI server can't be reached right now." with "Try again"                                                                   |
| over a bound (section 2)                           | 409 `results-too-large`: per study, units, observations and calls; the limits | a table of the studies with their sizes, which studies fit, and a button that narrows the study filter. Never a partial table     |
| a unit, variable or trial the server does not have | 404 `…-not-found`                                                             | the shell's "not found"                                                                                                           |
| `not-offered` on an optional call                  | not an error: the fallback is used                                            | nothing                                                                                                                           |

- **A failure halfway never yields a partial view.** A frame is built only from a complete read.
- Sections show their failure in place, and loaders return `brapi-busy` and `brapi-unavailable` as data.

### 11. Fixtures

**`mira-0.6.0` is enough for the journey**, and there is **no re-recording**:

- 3 studies, 24 units, 2,037 observations (time series), 4 variables (3 numerical, 1 nominal) and 6–7 germplasm per study;
- the journey opens the trial, picks `Plant_Height`, reads the top 10 (fewer than 10 germplasm, so the list is short and says so) and opens one.

**`minimal` gains, by hand**, what the specification allows and MIRA lacks:

- the calls `variables/{observationVariableDbId}`, `observationunits/{observationUnitDbId}` and `observationlevels`;
- variables of all seven data types:
  - an ordinal and a nominal scale with categories;
  - a `Code` scale;
  - a numerical one with `decimalPlaces` and `units`;
  - `ontologyReference`s with an `https:` and a `javascript:` documentation link;
- units at `plot` and `plant` with `block`, `rep` and `plot` relationships and `levelOrder`, `entryType`, `geoCoordinates`, and one relationship pointing at another unit;
- missing cells, non-numeric values (`NA`, `1,5`), observations without a timestamp, two values at one timestamp, and a unit whose germplasm has no PUI;
- twelve germplasm where three tie at place 10 of a variable;
- observations with a `season` object, and a germplasm with time series in two studies.

**The swappability set (backlog; plan, section 6).**

- **Recording.** A second set, `brapi-test-server-2026-12`, is recorded from the BrAPI test server with the existing recorder. The token `XXXX` is piped on stdin, never in CI.
- **Recorder changes:**
  - `--set <name>`;
  - `--study <studyDbId>` (repeatable), to choose the studies to record, since the sandbox's first program has no data;
  - an anonymisation that names no MIRA host. Person fields are replaced as before.
- **Review.** The sandbox holds other users' writes. The maintainer reviews the set before it is committed, as for MIRA.
- **The E2E stack.** The stack `brapi-swap` (ports 4179/4189) runs this set with **fewer calls**: brapi-mock switches off every `POST search/*` and every single-item call. So the `GET` fallbacks, `readOne`'s filtered lists and `brapi.client`'s choice of `GET` are what run.
- **Journeys:** only the M5 journey (trial, trait, top 10, open one), tagged `@swap` (maintainer's answer 6). Its data (which trial, which trait) moves into `e2e/support/journey-data.ts`, keyed by fixture set. The other specs stay on `brapi` only.
- On the test server's set the journey finds `study1`'s `Corn Stalk Height` and two or three accessions, so the top-10 list is short and says so.

**The performance check.**

- **The fixture.** A generated set, `large-10k`, built by a function in `brapi-mock` (`generateLargeTrial`), not committed as JSON:
  - 1 trial, 4 studies, **10,000 units**, 10 variables, one observation per unit and variable (100,000 observations, 5 % missing);
  - observation objects shaped and sized like MIRA's (about 690 bytes), since parsing is what costs.
- **The check.** A Playwright spec on its own stack `brapi-large` (ports 4180/4190):
  1. opens the results view once to fill the cache (11 calls at 10,000 per page);
  2. waits past the memo's 60 s (or clears it through a test-only control);
  3. measures navigation to the first table row visible: **fails above 3,000 ms**;
  4. measures a sort change on the warm memo: under 1,000 ms.
- It runs in CI with the E2E suite, about 1 minute. It is a test, not a manual check.

### 12. Smoke

The nightly smoke test gains the M5 journey against the BrAPI test server, with `XXXX` as in M4. The journey assumes no data:

1. open "Trial results";
2. take the first trial whose results view has a numerical variable with values (the test server's `study1` with `Corn Stalk Height`);
3. open its distribution and check that the extremes list at least one accession;
4. open its first germplasm.

One retry, as in M3. It is not run on pull requests.

### 13. Delivery: three pull requests

1. **Reads and routes:**
   - `brapi.client`: per-entity page sizes, the server's page size cap, and `linkOf` moved in;
   - `brapi.core`'s and `brapi.germplasm`'s public services;
   - the module, its manifest and permission, the variable list and page;
   - `ResultsSource`, the study frame, the bounds, time aggregation, the results route and the trials entry route;
   - the `minimal` additions;
   - unit tests (aggregation, parsing by type, the bounds, filters as BrAPI reads);
   - integration tests with gating.
2. **The results view and distributions:**
   - the results page with filters, `rows=germplasm`, and wide pages;
   - statistics, the histogram and the extremes;
   - the chart adapter's `boxplot` type, with its harness scene and component spec;
   - the distribution route and page;
   - the study section "Trait summary";
   - the line chart over time.
3. **Unit, selection, sections, E2E:**
   - the unit page;
   - the selection model, selectable `DataTable` rows and chart selection, with component specs;
   - the germplasm section with its line chart;
   - the `variable.section` registry and the fixture module `test.variable-section`;
   - the selection's CSV download;
   - the E2E journey;
   - the swappability set and stack;
   - the performance stack, the smoke spec, docs and the release changeset.

All three go into `dev` before `release/0.6.0`.

## Consequences

- A trial's results answer from the cache in well under 3 s. A cold read of MIRA's largest study costs 9 calls, and its whole trial 25. A view above the bounds says so and narrows by study, never by cutting.
- M6 replaces the live source behind `ResultsSource`, and the views do not change.
- Researchers see raw values, cells aggregated over time, and raw means per germplasm. BLUEs come in a milestone of their own, on the SLURM cluster.
- A selection of germplasm keyed by PUI exists in the browser tab, ready for M7.

### Changes to `brapi.client`

- `pageSize` becomes per entity (default 10,000 for `observations` and `observationunits`), and paging follows a server's smaller page size.
- `linkOf()` moves here from `brapi.germplasm`.
- The first quirk flag, `observationsByUnit`, for the BrAPI test server ("Found while implementing", PR 3).

### Changes to `brapi.core` and `brapi.germplasm`

- `brapi.core` gets a public service: trials with their studies; a study's name, location and seasons.
- `brapi.germplasm` gets a public service: `puisOf(germplasmDbIds)`.
- Their other public exports are unchanged.

### Changes to copied Scorpion code

These are generic and can be offered back:

- **contracts, problems:** a `DomainError` may carry further members of its problem (`extensions`, RFC 9457 section 3.2), which `problemFor` writes beside the standard ones and never over them. The `409 results-too-large` uses it for each study's size (PR 1).

- **ui-kit, chart adapter:**
  - the type `boxplot` (five numbers and outliers per category, with ECharts' `BoxplotChart` and `ScatterChart` loaded with the adapter);
  - `select` with a point index;
  - `highlight`;
  - `tableOf` and the keyboard for boxes.
- **ui-kit:** `selection.ts` and selectable rows in `DataTable`.

### New runtime dependencies

None. The statistics take about a hundred lines with tests. A statistics library would only be needed for BLUEs, which are not in M5.

## Maintainer's answers (2026-12-23)

The draft left ten questions open:

1. **Page size:** accepted. `pageSize` becomes per entity, 10,000 for observations and units, and paging follows a server's smaller page size (section 2).
2. **BLUEs:** wanted, but **as a separate milestone**, not in M5.
   - The model is a mixed model per study: germplasm fixed, rep random, and block within rep random when present, fitted by REML. Across studies, study is fixed and rep within study random.
   - It runs on the SLURM cluster through `slurmrestd`: a CWL workflow with an R and lme4 Docker image, pinned by digest (section 4).
   - The cluster set-up still to be done is in the backlog. The plan gains the milestone when its ADR is written.
3. **Dependencies:** `brapi.core` is required, with its new public service; `brapi.germplasm` is optional, with `puisOf` (section 1).
4. **Reading:** per study, at most 20 studies, 50 calls and 200,000 observations per view (section 2).
5. **Time series:**
   - the default is `last`, with the other modes to choose (section 3);
   - line charts with their tables go on the variable view over time (section 4), on the unit page (section 6) and in the germplasm section (section 8).
6. **Swappability:** the BrAPI test server's recorded set, on the stack `brapi-swap` with every search and single-item call off, running **the M5 journey only** (section 11).
7. **Performance check:** a Playwright spec on the stack `brapi-large` with a generated 10,000-unit trial, in CI (section 11).
8. **Smoke:** the nightly run gains the M5 journey, without assuming any data (section 12).
9. **Selection:** in `sessionStorage`, at most 5,000 germplasm, with "copy PUIs" **and a CSV download** (section 7).
10. **Sections:** "Trait summary" and "Observations of this germplasm", **plus a registry `variable.section`** with a fixture module and its E2E check (section 8).

## Found while implementing

- **PR 1, the entry route.** `GET /api/internal/trials` is brapi.core's trial list, so the entry list of the trial results is `GET /api/internal/results/trials` (section 9). Its page stays `/trials/results`.
- **PR 1, the page size setting.** `brapi.client` keeps its setting `pageSize` (the default for every entity, so stored settings stay valid) and gains `pageSizes`, the size per entity (section 2).
- **PR 1, the catalogue code.** brapi.core's list helpers (`runList`, the facet values and the list query) moved to `@divportal/contracts/catalogue` and `/facet-values`, so the variable list and the results share them.
- **PR 1, location and season filters.** A unit's location is its own `locationDbId`, else its study's; its seasons are its observations' `season`, else its study's `seasons` (section 3).
- **PR 2, problem members in the client.** The client parsed a problem with a strict schema and dropped the members a problem may carry, such as the `studies` and `limits` of `results-too-large`. `problemSchema` (`@divportal/contracts`, copied from Scorpion) now keeps unknown members (`.loose()`).
- **PR 2, links to germplasm.** brapi.germplasm is an optional peer: the results and the distribution answer `germplasmPages`, true only while it is on, and the pages link a germplasm only then.
- **PR 2, a study section's calls.** A `study.section` entry may list only optional calls of its module. "Trait summary" reads only required calls and lists none: it shows whenever the module is on.
- **PR 2, the main navigation.** At the maintainer's request the left sidebar became daisyUI's megamenu in a navbar (https://daisyui.com/components/megamenu/#megamenu-in-a-navbar): on the left, next to the instance's name, the links of the section `main` and one button per other section, each opening its links as one flat column in a dropdown under it; on the right the theme, the header widgets and the account. Nothing is nested any more: an entry below another (`/admin/users/pending` below `/admin/users`) is listed at the same level. The section `account` (profile, notification settings) is in the account menu above signing out; the inbox has no entry, since the header's inbox indicator opens it. The API documentation and About moved to the footer (section `footer`, a list "About this portal"). Below 1024 px (`lg`) the menu is a popover opened by a menu button at the right end, drawn vertically with every section open, as in daisyUI's example; below 640 px the theme buttons are hidden (the system's choice applies). The sections have a fixed order, `main`, `explore`, `account`, `admin`, then any other in the order of its first entry (`core.ui-shell`'s navigation service). The collapsed rail of the sidebar is gone. All of this changes code copied from Scorpion (the shell's header, sidebar and footer, the navigation service, the nav entries of core.ui-shell and core.notifications).
- **PR 3, the BrAPI test server and observations by study.** The test server answers no observations to a filter by study (`POST search/observations` with `studyDbIds`, `GET observations?studyDbId=`), though its observations name their study; filters by unit, variable and germplasm work. The results view reads observations per study (section 2), so on that server every trial showed 0 observations, which blocked the smoke journey (section 12) and the swappability set (section 11). The maintainer chose a quirk flag in `brapi.client` (CLAUDE.md, BrAPI rule 3): `observationsByUnit`, off by default, reads a study's observations through its units' `observationUnitDbIds` (1,000 units per `POST`, one per `GET`). Under the flag the first page counts only the first batch, so the bound of section 2 sees part of a study's observations; the flag is for small servers. The smoke workflow turns it on with `SMOKE_BRAPI_QUIRKS`. The swappability stack does not need it: the recorder reads observations by unit, and brapi-mock filters by study as the specification says.
- **PR 3, the start page's tiles.** The maintainer added tiles for the start page to PR 3: brapi.core's "Recent studies", brapi.germplasm's "Find germplasm", and brapi.phenotyping's "Trial results" and "Your selection" (the last a singleton), each a `ui.widget` contribution of its module. Their reads share the BrAPI budget (backlog).
- **PR 3, PUIs for the selection.** The rows of the results, the top and bottom tables and the germplasm section carry `germplasmPUI` (from brapi.germplasm's `puis.of` while it is on; `null` when a germplasm has none), and `GET …/results?keys=all` answers the keys of every matching row, so "Select all" needs no second read of the rows. A selection is at most 5,000 germplasm (section 7).
- **PR 3, the performance stack.** The stack `brapi-large` uses ports 4181/4191, not 4180/4190: `fetch` refuses 4190 (ManageSieve is on the Fetch standard's list of bad ports). Its server forgets a study's parsed frame after 5 s (`E2E_PHENOTYPING_MEMO_MS`), so the timed read parses everything again from brapi.client's cache, as after the memo expires. The E2E server builds brapi.phenotyping from its manifest for that, so it is listed among the files the boundary rule lets import manifests.
- **PR 3, the swappability stack.** The M5 journey's steps live in `apps/web/e2e/support/journeys.ts` and run from two specs, `brapi-server.spec.ts` (stack `brapi`) and `brapi-swap.spec.ts` (stack `brapi-swap`), rather than one spec tagged `@swap`: the stack `brapi` runs its spec in order, from connecting the server, and the swap stack starts connected. The set `brapi-test-server-2026-12` was recorded with `--study study1`, the one study of the test server with observations (the recorder gained `--study`).
- **PR 3, the fixture sections.** `test.variable-section` contributes the fixture section of `variable.section` (order 10). The germplasm page's fixture section moved to order 40, after "Observations of this germplasm" (order 30). The test harness's pool of module packages gained brapi.germplasm and brapi.phenotyping, so their optional peers resolve as in a profile.
