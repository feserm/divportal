# DivPortal Rebuild: Implementation Plan

Status: draft, 2026-12-21
Inputs: *DivPortal rebuild: product vision* (Claude Doc) and Scorpion's architecture (`scorpion-monitoring/scorpion`, `docs/architecture.md`), which DivPortal adopts.

This plan turns the vision into 10 milestones (M0–M9) in three phases, and each phase ends at a gate. Every milestone ends with a release: work is integrated on `dev`, and a `release/*` branch merges it into `main` with a version tag (M0 is `v0.1.0`). There are no calendar dates. Sizes are relative: S ≈ 1 week, M ≈ 2–3 weeks, L ≈ 4+ weeks for one developer.

---

## 1. Ground rules for every milestone

A milestone is **done** only when all of the following hold:

1. Code is merged to `dev` through pull requests with CI green (lint, type check, unit, integration, contract, and E2E tests for every affected journey), and the milestone is released and tagged.
2. Every new route declares a `permission` (or `public: true` with a reason) and has a test for a denied request.
3. Every multi-row write runs in one transaction and has a rollback test.
4. Every input is validated with Zod. Invalid input returns 422 (problem+json), never 500.
5. New tables live in the owning module, prefixed with the module's table prefix.
6. **No feature calls the BrAPI server except through `brapi.client`.** Every module declares the BrAPI calls it needs in its manifest, and its UI is tested with those calls missing from `/serverinfo`.
7. **No MIRA-specific code.** Anything MIRA does differently from the BrAPI 2.1 spec is handled in `brapi.client` behind a documented quirk flag, never in a feature module.
8. Module docs (`modules/<id>/README.md`) are updated. The manifest is the source of permissions, settings, registries, jobs and BrAPI requirements.
9. Every merged pull request carries a changeset, except docs-only pull requests.

Terms come from Scorpion's architecture: **kernel**, **manifest** (`defineModule`), **registry**, **profile**, **service layer**. DivPortal adds **capability** (a BrAPI call that `/serverinfo` declares) and **collection** (a named set of germplasm plus traits and studies, the hand-off between exploration and analysis).

---

## 2. Milestone overview

| # | Milestone | Phase | Size | Depends on |
|---|---|---|---|---|
| M0 | Repository bootstrap from Scorpion's kernel and core modules | 1 Foundation | M | none |
| M1 | Capability gating in the kernel and the shell | 1 Foundation | S | M0 |
| M2 | `brapi.client`: generic BrAPI 2.1 client, token, paging, search, cache, mock server | 1 Foundation | M | M1 |
| **G1** | **Gate 1: an operator connects a BrAPI server and sees its capabilities** | | | M0–M2 |
| M3 | `brapi.core`: programs, trials, studies, locations, study page | 2 Exploration | M | G1 |
| M4 | `brapi.germplasm`: germplasm search and page with MCPD passport | 2 Exploration | M | G1 |
| M5 | `brapi.phenotyping`: variables, trial results, distributions, unit detail | 2 Exploration | L | M3, M4 |
| M6 | `phenotyping.index`: local phenotype read model synced from BrAPI | 2 Exploration | M | M5 |
| **G2** | **Gate 2: exploration profile live; the old DivPortal can be switched off for browsing** | | | M3–M6 |
| M7 | `collections`: build, share and hand off germplasm collections | 3 Analysis | M | G2 |
| M8 | `workflows.clowm`: submit, track and fetch CloWM runs | 3 Analysis | M | G1 (can start in parallel with phase 2) |
| M9 | `analysis.gwas`: DivAssociate runs from a collection, Manhattan plots linked back | 3 Analysis | L | M6, M7, M8 |
| **G3** | **Gate 3: v1 released** | | | all |

M3 and M4 don't depend on each other. M8 depends only on G1, so a second developer can take it during phase 2.

---

## 3. Phase 1: Foundation

### M0: Repository bootstrap (M)

**Goal:** a wired monorepo that runs Scorpion's proven kernel and core modules under the DivPortal name, with no Scorpion domain code left.

- Copy from Scorpion: the pnpm workspace layout, toolchain (TypeScript strict, ESLint with the boundaries rule, Prettier, Vitest, Testcontainers, Playwright), Docker build with a `PROFILE` argument, CI workflows, changesets, branch policy.
- Copy `packages/kernel`, `packages/contracts`, `packages/ui-kit`, `packages/testing`, `packages/sanitize`.
- Copy `core.identity`, `core.authz`, `core.settings`, `core.audit` and `core.ui-shell`, plus `core.notifications`, `core.blob` and the breached-password check of `packages/integrations`, which `core.identity` depends on (mail, avatars and logos, ASVS 6.2.12), and `public-api`, the generic shell of `/api/v1` (its document and CORS settings; ADR-0002).
- Remove every registry, KPI and bibliometrics module, and every Scorpion-specific vocabulary, seed and test.
- Rename the CLI (`divportal`), packages (`@divportal/*`), environment variables and default branding.
- Profiles: `full` (everything) and `explore` (no analysis modules).
- ADR-0001 "Adopt Scorpion's architecture", ADR-0002 "Copy the kernel and core modules instead of sharing a package", with the commit of Scorpion they came from.

**Acceptance:** `pnpm i && pnpm check && pnpm test` passes on a clean clone. The `full` image starts, answers `/healthz` and `/readyz`, and an admin can sign in (local account and OIDC).

### M1: Capability gating (S)

**Goal:** a module or a widget appears only when the backend offers what it needs.

- Manifest field `brapi: { requires: [...], optional: [...] }`, listing calls as `{ service, method }` pairs as `/serverinfo` spells them (for example `{ service: 'search/germplasm', method: 'POST' }`).
- A capability registry in the kernel, filled from the latest `/serverinfo` (M2 fills it; M1 ships with a static test source).
- A module whose required calls are missing is disabled: no routes, no menu entries, no widgets. An optional call that's missing hides only the widgets that declare it.
- The operator's settings page lists each module with its state: on, off by setting, or unavailable because of missing calls (and which ones).
- ADR-0003 "Capability gating from /serverinfo".

**Acceptance:** a test module that requires `{ service: 'studies', method: 'GET' }` disappears when the static capability source drops `studies`, and its widget that needs `{ service: 'seasons', method: 'GET' }` disappears on its own.

### M2: `brapi.client` (M)

**Goal:** one generic, tested way to read any BrAPI 2.1 server.

- Settings: base URL, API token (in the encrypted secrets store), page size, request concurrency, cache lifetimes.
- Typed client generated from the official BrAPI 2.1 OpenAPI specification, so types aren't written by hand.
- Paging as async iterators. Bearer token on every request. 429 handling with `Retry-After` and one shared limiter, because all users share one token.
- Search: prefer `POST /search/{type}` when the capability exists and fall back to filtered `GET`. Handle both a synchronous 200 and the 202 + `searchResultsDbId` polling pattern (MIRA answers synchronously).
- A Postgres response cache with a lifetime per entity type. No Redis.
- A scheduled job that refreshes `/serverinfo` and feeds the capability registry. A manual "re-check" button for the operator.
- `packages/brapi-mock`: a small mock BrAPI server for tests, seeded with fixtures recorded from MIRA (anonymised where needed). It can turn calls on and off to test gating.
- Quirk flags for documented deviations of a specific server, off by default.

**Acceptance:** contract tests pass against the mock. A test proves the limiter keeps to the configured concurrency and honours `Retry-After`. The admin page shows MIRA 0.6.0's 16 calls.

### Gate 1

An operator deploys DivPortal, enters the BrAPI URL and token, and sees which modules the server supports. Security review of token storage and the server-side proxy: the token never reaches the browser.

---

## 4. Phase 2: Exploration

### M3: `brapi.core` (M)

**Goal:** browse what's in the server and understand one study.

- Lists with facets: programs, trials, studies (by type, location, season, program), locations (table and map).
- Study page: metadata, location, study type, dates, contacts, the variables observed, unit counts per observation level, links to its trial and program.
- A `study.section` registry so later modules (phenotyping, collections) add sections to the study page without editing it.
- Requires `studies`, `trials`, `programs`, `locations`, `studytypes`. Optional: `seasons`.

**Acceptance:** E2E journey "find a study by location and open it" against the mock and against MIRA in a smoke test.

### M4: `brapi.germplasm` (M)

**Goal:** find an accession and see everything about it.

- Search by name, accession number, PUI, genus and species, with `POST /search/germplasm` when available. Origin is shown but not searchable: BrAPI 2.1 has no filter for it (ADR-0006, maintainer's answer 2; backlog).
- Germplasm page: core fields, the MCPD passport (optional `germplasm/{id}/mcpd`), and the studies it was observed in (through observation units).
- A `germplasm.section` registry, like the study page's.
- `germplasmPUI` is shown and copyable, and used as the stable key everywhere outside the BrAPI server.

**Acceptance:** E2E journey "search an accession, open its passport, jump to a study it was grown in".

### M5: `brapi.phenotyping` (L)

**Goal:** look at the results of a trial and spot something interesting.

- Variables: list and detail (trait, method, scale, ontology references as the server provides them).
- Trial results view: units × variables table with filters (study, location, season, observation level), built from `search/observationunits` and `search/observations`.
- Per variable: a distribution (histogram and box plot per study or location), summary statistics, extreme accessions highlighted.
- Observation unit detail: position, level relationships (rep, block, plot), observations, its germplasm.
- Selection from any table or plot is a first-class action, ready for collections (M7).
- Charts go through ui-kit's chart adapter (ECharts).

**Acceptance:** E2E journey "open a trial, pick a trait, find the top 10 accessions, open one". Large-trial performance check: a trial with 10,000 units renders its results view in under 3 seconds from cache.

### M6: `phenotyping.index` (M)

**Goal:** fast cross-study queries without hammering the BrAPI server.

- A local read model of observation units and observations (with germplasm PUI, study, location, season, level relationships), harvested by a scheduled job.
- Full refresh per study, since BrAPI has no "changed since" filter. Incremental sync behind a capability flag if the server adds `lastUpdated` later.
- Admin page: last sync, duration, counts, errors, manual trigger.
- Read service used by M5's cross-study views and by M9's phenotype export.

**Acceptance:** a full harvest of MIRA finishes within the rate limit. Counts match the server for three sample studies.

### Gate 2

The `explore` profile runs in production against MIRA, with login for internal and external users. The old DivPortal's browsing features can be switched off.

---

## 5. Phase 3: Analysis

### M7: `collections` (M)

**Goal:** turn "this looks interesting" into a reusable set.

- Model: collection (name, description, owner, visibility: private or all users), members keyed by `germplasmPUI` with the `germplasmDbId` at the time of adding, chosen variables and studies.
- `collection.source` registry: any table or plot that can select germplasm contributes an "add to collection" action.
- `collection.consumer` registry: analysis modules register what they do with a collection (GWAS in M9; CSV export ships here as the first consumer).
- Collection page: members with key traits, provenance (where each member came from), and actions from consumers.

**Acceptance:** E2E journey "select extreme accessions in a distribution, add them to a new collection, export it as CSV".

### M8: `workflows.clowm` (M)

**Goal:** run Nextflow workflows on CloWM from DivPortal with the operator's service account.

- Starts with a one-week spike against the CloWM API: authentication for a service account, uploading inputs to CloWM's S3 storage, starting a workflow version with parameters, reading status and outputs. The spike result is ADR-0004.
- Settings: CloWM URL, service account credentials (secrets store), bucket for inputs and outputs.
- `workflow.definition` registry: an analysis module registers a workflow (CloWM workflow id and version, parameter schema).
- Run model: who started it, from which collection, parameters, input files, CloWM execution id, status, outputs, timestamps.
- A job that polls status with backoff and fetches outputs when a run finishes. Run list and run page.

**Acceptance:** a test workflow registered by a test module runs end to end on a CloWM staging instance, or against a recorded mock in CI.

### M9: `analysis.gwas` (L)

**Goal:** a GWAS from a collection in a few clicks, with results that lead back to the data.

- Write `docs/gwas-spec.md` first. It decides:
  - how `germplasmPUI` values map to VCF sample names, and what happens to members missing from the VCF;
  - the phenotype modes: raw, mean per accession, and BLUEs; the BLUE model and where it runs (in DivPortal, in a small R step, or as a step of the workflow);
  - covariates;
  - how a Manhattan plot links a SNP back to germplasm. This needs per-accession allele calls for the top hits, which DivAssociate doesn't output today, so it may need a new workflow output.
- Wizard: collection → traits → phenotype mode → covariates → review → submit.
- Export: `samples`, `phenotypes` and `covariates` files keyed by PUI, from `phenotyping.index`.
- Results: GEMMA output parsed into a table; a Manhattan plot per trait (ECharts, large-data mode, non-significant points thinned) and a per-chromosome view; a significance threshold line; each hit links to germplasm and observation units.
- Registers itself as a `collection.consumer` and a `workflow.definition` (DivAssociate on CloWM).

**Acceptance:** E2E journey "collection → GWAS with BLUEs → Manhattan plot → click a hit → germplasm page" on a small fixture dataset. A known-positive control trait reproduces the expected peak.

### Gate 3

v1 released: the `full` profile runs against MIRA, the GWAS journey works end to end, and the documentation for operators is complete.

---

## 6. Cross-cutting

- **Testing against the backend:** every feature is tested against `brapi-mock`; a nightly smoke test runs the main journeys against MIRA with a read-only token.
- **Swappability check:** from M5 on, CI runs the E2E suite against a second fixture set that comes from a different BrAPI server (for example the BrAPI test server), with fewer calls enabled.
- **Accessibility:** WCAG 2.2 AA for all journeys, using Scorpion's axe-based Playwright checks.
- **Performance budgets:** page loads under 3 s from cache; no user action triggers more than 50 BrAPI calls.

---

## 7. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| PUIs don't match VCF sample names | GWAS on the wrong lines | Spot check before M9; the GWAS spec defines a mapping and a pre-submit report |
| DOI-style PUIs break PLINK or GEMMA IDs | Workflow fails or mangles IDs | Test run of DivAssociate with PUIs in M8's spike |
| Units lack rep and block | No BLUEs | Check MIRA's data in M5; raw and mean modes still work |
| One shared token hits rate limits | Slow pages, slow sync | Shared limiter, cache, local index (M2, M6) |
| The copied kernel drifts from Scorpion | Security fixes need porting twice | Record the source commit; review Scorpion's security changes each release; revisit a shared package after G3 |
| CloWM API doesn't support service accounts as planned | No GWAS submission | Spike at the start of M8, before the GWAS work |

---

## 8. After G3 (backlog, not planned)

- Entry-point modules: heritability and repeatability per trait, outlier finder, G×E across locations and years, trait correlations.
- Further analysis workflows through the same `collection.consumer` and `workflow.definition` registries.
- Genotyping endpoints from BrAPI, once a server offers them.
- Pedigree, germplasm attributes and images on the germplasm page, once MIRA offers them.
