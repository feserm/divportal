# Backlog

Work that came up outside the current milestone's scope. Each item names where it came from. Move an item into a milestone in `implementation.md` before working on it.

## From M0 (repository bootstrap)

- **Public API (v1).** The `/api/v1` mount, token scopes, CORS, `/docs`, the Scalar reference and the `public-api` module are kept from Scorpion, but DivPortal has no v1 data route yet; Scorpion's came from its domain modules. Decide whether DivPortal offers a public API and which routes it has. With the first v1 route, bring back the two E2E tests removed in M0:
  - the reference journey: make a token, call the API from the reference, check the audit trail and the logs;
  - the browser CORS flow.

  The helpers `callFromReference` and `browserState` in `apps/web/e2e/support/reference.ts` are kept for them.

- **Dashboard widgets.** The dashboard keeps its grid, its settings form and the administration cards of the core modules. Scorpion's analytics widgets left with its KPI modules, so a plain user's dashboard is empty. Add DivPortal widgets (recent studies, my collections, my runs) with the modules that own the data, and an E2E test of a dashboard with them.
- **Wide pages.** The start page and the germplasm pages use the full width (`WIDE_PAGES` in `apps/web/src/routes/+layout.svelte`). Add the trial-result tables (M5) there when their pages arrive.
- **Repository address in the footer.** The footer names the software and its licence, but does not link to a repository until the remote exists (`apps/web/src/lib/software.ts`, `url: undefined`). Set it once the repository has a public address.
- **Public README links.** `README.md` and the module READMEs link to Scorpion's documents at the pinned commit. Replace them with DivPortal's own documents where DivPortal writes one (architecture overview, security notes).
- **Security documents.** Scorpion keeps `docs/security/*` (ASVS mapping, authentication, threat model) and an ASVS impact workflow; DivPortal copied only the generated route table (`docs/security/authorization.md`). Decide which security documents DivPortal maintains and whether the ASVS workflow comes back.
- **Documentation export and screenshots.** Scorpion's documentation export (Scorpion ADR-0047) and its documentation screenshots were left out. Bring them back if DivPortal publishes operator or user documentation from the code.
- **Demo data.** Scorpion's demo seed (Scorpion ADR-0046) was removed with its domain. A DivPortal demo would come from `brapi-mock` fixtures (M2), not from seeded tables.
- **Vocabulary journey.** No module of `full` declares a vocabulary in M0, so the E2E test that adds, relabels, deactivates and removes a term (and the accessibility check of the term editor) was replaced by a check of the empty page. Editing stays covered by the route and service tests over a fixture module. Bring the journey back with the first DivPortal module that declares a vocabulary.

## From M1 (capability gating)

- **The /serverinfo source (M2).** `brapi.client` contributes the entry of `kernel.capabilitySource`. It answers from the latest `/serverinfo` its job stored, keeps the last good answer when the server cannot be reached, and calls `ctx.capabilities.refresh()` after each read and after the operator's "re-check". It also refuses any call the server does not offer, which event handlers of a module that is not on rely on (DivPortal ADR-0003, section 5).
- **Optional calls in later registries (M4 onwards).** Collection sources and exporters may let their entries declare `brapi` calls, as `ui.widget` and `study.section` (M3) do. The kernel already checks the field on any contribution. The owner of each registry filters with `ctx.registryEntries()` and `ctx.capabilities`.
- **Faster propagation between processes.** A capability or switch change reaches another process within 5 s, because each process caches it that long. If that is too slow in practice, a Postgres `LISTEN/NOTIFY` on change would remove the wait without adding a service.
- **Tell the operator when a module becomes unavailable.** Today only the operator page shows it. A notification (`core.notifications`) when a capability change takes a module away would help, once real modules depend on it.

## From M2 (`brapi.client`)

- **Token paging.** `nextPageToken` is not supported (DivPortal ADR-0004, section 5). BrAPI 2.1 keeps it only for genotyping calls; add it with the first module that reads them.
- **Observation volume (M5, M6).** MIRA's observations are time series: about 85 per plant in the recorded ARC, thousands per study. Size the trial results view and the phenotype index for that, and check whether `observationTimeStamp` filters are needed.
- **Re-record when MIRA changes.** The `mira-0.6.0` fixture set is pinned to that version. Record a new set (`mira-<version>`) with each MIRA release that changes the calls, and keep the old one while a deployment still runs it.
- **Swappability fixture set (M5).** The plan's second fixture set from another BrAPI server (for example the BrAPI test server) can be recorded with the same script.
- **A fresh sign-in before replacing a secret.** `PUT /secrets/{name}` needs `core.settings.secret.write` but no recent authentication (copied from Scorpion). The BrAPI token is the most valuable secret so far; ask for one in `core.settings` and offer the change back to Scorpion (Gate 1 notes, `docs/security/brapi-token.md`).
- **Which modules a server change affects.** The page `/admin/brapi` links to `/admin/modules`; it could also list, per offered call, the modules that need it, once M3 and later add modules with BrAPI requirements.

## From M3 (`brapi.core`)

- **Page-by-page lists for very large servers.** The lists read each whole entity list and filter it locally, bounded by `catalogueLimit` (default 5,000, editable; DivPortal ADR-0005, section 2 and answer 1). A server with more rows than an operator wants to read needs a second mode: filters passed to `GET` or `POST search/studies`, sorting by the spec's `sortBy`, no facet counts and no free text. Build it when a deployment needs it.
- **The Inter typeface.** IPK's style guide recommends Inter (`docs/style-reference.md` §5; ADR-0008 kept the system fonts). Self-hosting it (`@fontsource-variable/inter`, OFL) adds a runtime dependency and font files on a first visit; the CSP's `font-src 'self'` already allows it.
- **An operator's own tile server.** The maps use OpenStreetMap's own tiles, fixed (ADR-0007). An instance with heavy use, or one that may not send visitors' IP addresses to OSM, needs a setting naming another tile server (its URL template and attribution), with `img-src` following the setting.
- **A smoke run against MIRA.** The nightly smoke test runs against the public BrAPI test server, since GitHub's runners cannot reach MIRA (ADR-0005, section 11). From inside IPK the same journey runs against MIRA by hand: `SMOKE_BRAPI_URL=<MIRA's base URL> SMOKE_BRAPI_TOKEN=… BRAPI_PRIVATE_HOSTS=<MIRA's host> pnpm test:smoke`. Decide whether a release checklist asks for it.
- **Parsed lists across processes.** A process keeps a parsed whole list for 30 s and is not told when the token or the base URL changes, so it may show the old server's lists for up to 30 s after such a change. If that matters, forget the memo on `settings.secret.changed@1` and `settings.changed@1` of `brapi.client` in every process.

## From M4 (`brapi.germplasm`)

- **A local germplasm name index.** BrAPI 2.1 matches germplasm names, accession numbers and PUIs only exactly and case-sensitively, and so do MIRA 0.6.0 and the BrAPI test server (DivPortal ADR-0006, section 2, answer 1). Partial, prefix and case-insensitive search, and search by origin (`countryOfOriginCode`, MCPD origin; answer 2), need a local read model of the germplasm synced by a job, like M6's phenotype index. Build it when a deployment asks for it.
- **What a collection stores for germplasm without a PUI.** 6 of MIRA's 11 germplasm have no `germplasmPUI`, and the BrAPI test server repeats one PUI on six germplasm. M4 shows "no PUI"; M7's ADR decides what a collection keeps for them (the DbId alone, or refusing them) (ADR-0006, section 6, answer 4).
- **MIRA's `species`.** MIRA 0.6.0 writes the binomial (`Zea mays`) in `species`, where BrAPI 2.1 and MCPD ask for the epithet (`mays`). DivPortal shows it without repeating the genus and filters as typed; report it to the MIRA team (ADR-0006, answer 3).
- **Pedigree, progeny and attributes.** `germplasm/{germplasmDbId}/pedigree`, `/progeny` and `attributes` are not read in M4. They would be sections of the germplasm page.

## From M5 (`brapi.phenotyping`)

- **BLUEs on the SLURM cluster (a milestone of its own).** The maintainer wants BLUEs, as a separate milestone, not in M5 (DivPortal ADR-0009, section 4, answer 2). The model is a mixed model per study: germplasm fixed, rep random, and block within rep random when present, fitted by REML; across studies, study fixed and rep within study random. It runs on the SLURM cluster next to DivPortal through `slurmrestd`: a CWL workflow with an R and lme4 Docker image, pinned by digest, whose input holds only PUI, rep, block and value. Write its ADR and add the milestone to `implementation.md` before starting. The cluster set-up still to be done (nothing exists yet):
  - a `slurm-divportal` service user in `registry/users.yaml`, in the range 3000–3999 (only `slurm-smoke` exists), then `scripts/bibigrid apply` and `site.yml --limit storage`, so that the UID also exists on the storage VM;
  - a DivPortal namespace following `k8s/smoke/slurm.yaml`: a Service without a selector, an EndpointSlice pointing at `master:6820`, and an egress NetworkPolicy allowing that traffic;
  - a directory such as `/data/divportal`, owned by that UID, for job input and output;
  - a first token: `scripts/slurm-token.sh <namespace> slurm-divportal`.
- **Derived traits from time series.** MIRA's `Tassel` records the days a tassel was seen; the informative value is the first such day (days to tasselling). M5 shows the series and the last value (ADR-0009, section 3). Derived traits (first or last day of a category, time to a threshold) would be a further aggregation mode.
- **Filters on values.** The results view filters by study, location, season and level, and sorts by any variable (ADR-0009, section 3). Range filters on numerical variables and category filters would narrow it further.
- **Shared unit reads on the study page.** A cold study page of MIRA makes 7 BrAPI calls, two of them the section "Trait summary" (`POST search/observationunits`, `POST search/observations`). brapi.core's and brapi.germplasm's sections read the units with `GET observationunits`, a different request, so the caches do not share it. At the default budget of 50 calls a minute (about 1.2 s a call once the burst is spent) the last section arrives after 8 to 9 s. One read shape for a study's units (or the phenotype index, M6) would save a call.
- **Variable names on brapi.core's study page.** "Variables observed" (brapi.core) does not link to the variable pages of brapi.phenotyping, which would be an `if` on another module; a registry of variable links would allow it (ADR-0009, section 8).
- **Select from a chart.** M5 selects germplasm from the results, the top and bottom tables and the germplasm section (ADR-0009, section 7). Selecting a histogram bin or the outliers of a box plot would need the chart adapter to report which data a bar or point stands for; the adapter's `onselect(index)` gives only the index today.
- **The start page's tiles and the BrAPI budget.** "Recent studies" and "Trial results" read the server when the start page opens, and the reads share the budget of 50 calls a minute with the rest of the portal. On a cold cache a page opened right after the start page waits longer. A tile could read only from the cache, or the start page could load its tiles after the page's own reads.
- **The quirk `observationsByUnit` and the bound on reads.** Under the flag a study's observations come in batches of units, and the first page counts only the first batch, so the results view's bound (ADR-0009, section 2) sees part of a large study's observations. Fine for the BrAPI test server; a large server with the same deviation would need the units' count to drive the bound.
