# CLAUDE.md

Guidance for Claude (and other coding agents) working in the DivPortal repository.

## What this project is

DivPortal is a modular web application that connects to one BrAPI server per deployment. Researchers explore trial results, germplasm and studies, build collections of interesting germplasm, and send them into analysis workflows (GWAS with DivAssociate on CloWM in v1). It replaces an earlier proof of concept, and no code is carried over from it.

DivPortal follows Scorpion's architecture (`scorpion-monitoring/scorpion`): a **modular monolith** with one server, one PostgreSQL database and many modules. Deployment **profiles** choose modules at **build time**. Operators turn modules on and off in settings at runtime, and a module only appears when the BrAPI server offers the calls it needs (**capability gating**). There is no runtime plugin loading.

Source documents, which win over anything here if they conflict:

- *DivPortal rebuild: product vision* (Claude Doc): scope, users, the core journey and open risks.
- `docs/implementation.md`: milestone plan (M0–M9) and the definition of done.
- `docs/adr/`: architecture decision records. Add one for any decision that changes the architecture.
- Scorpion's `docs/architecture.md` and ADRs, for everything DivPortal copied from it (kernel, core modules, request pipeline). ADR-0002 records the Scorpion commit the copy came from.

Before starting a task, find the milestone it belongs to in `implementation.md` and stay inside its scope.

## Stack

Node 24 LTS, TypeScript (strict), pnpm workspaces · Hono + `@hono/zod-openapi` · Zod · PostgreSQL 16 + Drizzle · pg-boss · `arctic` (OIDC), `@node-rs/argon2` · SvelteKit 5 (adapter-node), Tailwind + DaisyUI · ECharts (behind the ui-kit chart adapter) · pino, OpenTelemetry · Vitest, Testcontainers, Playwright.

Do not add a new runtime dependency without saying why in the PR description. Never add Redis or another stateful service: Postgres is the only required one, and it also holds the BrAPI response cache and the phenotype index.

## Repository layout

```text
apps/server            Hono app, kernel bootstrap, request pipeline, CLI (`divportal`), worker
apps/web               SvelteKit shell; module UIs are mounted through the ui.routes registry
packages/kernel        defineModule, loader, DI context, events, jobs, capability registry and module states (ADR-0003)
packages/contracts     createRoute helper, envelope/problem schemas, generated API client
packages/ui-kit        DataTable, Facets, SchemaForm, chart adapter, selection model
packages/sanitize      the server-side Markdown sanitiser
packages/integrations  the breached-password check and the address-range table (copied from Scorpion, trimmed)
packages/testing       Testcontainers setup, factories, contract-test helpers
packages/brapi-mock    (M2) mock BrAPI 2.1 server with recorded fixtures, calls switchable on and off
modules/core-*         identity, authz, settings, audit, notifications, blob, ui-shell (copied from Scorpion)
modules/public-api     the shell of /api/v1: its OpenAPI document and CORS settings (copied from Scorpion)
tools/eslint-plugin    the module boundary rule and the UI lint rules
modules/brapi-client   (M2) the only code that talks to a BrAPI server
modules/brapi-core     (M3) programs, trials, studies, locations
modules/brapi-germplasm  (M4) germplasm search and pages, MCPD
modules/brapi-phenotyping  (M5) variables, trial results, distributions
modules/phenotyping-index  (M6) local phenotype read model, synced by a job
modules/collections    (M7) germplasm collections, the hand-off to analyses
modules/workflows-clowm  (M8) CloWM runs with the operator's service account
modules/analysis-gwas  (M9) DivAssociate GWAS and Manhattan plots
profiles/*.ts          full, explore (explore = full minus the analysis modules)
```

## Commands

```bash
pnpm i                         # install
pnpm dev                       # docker compose (Postgres, Mailpit) + server + web, PROFILE=full
PROFILE=explore pnpm dev       # run another profile
pnpm check                     # lint, format, type check (incl. module boundary rule), generated files
pnpm test                      # unit + integration (needs Docker for Testcontainers)
pnpm test --filter @divportal/core-identity   # one package
pnpm test:contract             # the contract tests (internal API against OpenAPI)
pnpm test:e2e                  # Playwright against a stack the tests start (Chromium)
pnpm test:smoke                # the smoke journey against a real BrAPI server (SMOKE_BRAPI_URL); nightly in CI
pnpm db:generate --filter @divportal/<package>   # new Drizzle migration for a module
pnpm divportal profile:generate <name>   # compose a profile at build time
pnpm divportal start | worker | migrate | create-admin | set-secret <name>
pnpm build --profile <name>    # build one profile image
pnpm brapi:types               # regenerate the BrAPI types from the vendored spec (modules/brapi-client/spec)
pnpm --filter @divportal/brapi-client record --url <base URL>   # record a brapi-mock fixture set (token on stdin; never in CI)
pnpm --filter @divportal/brapi-mock start --control             # run the mock BrAPI server for development
pnpm changeset                 # describe your change for CHANGELOG.md
```

Run `pnpm check` and the tests of every module you touched before you say a task is finished.

## Module rules (hard rules)

1. **One module = one package** under `modules/`, with `module.ts` (a `defineModule` manifest) and `public.ts` (the only file other modules may import).
2. **Declare dependencies** in the module's `package.json`. Importing another module is allowed only through its `public.ts`. The ESLint boundaries rule enforces this; never disable it.
3. **Own your tables.** Table names start with the module's table prefix. Never read or write another module's tables; call its public service.
4. **Layers:** `ui/` → `routes/` → `service/` → `db/`. Route handlers are thin: parse, call one service method, map the result.
5. **The service layer is the only way to change data.** UI, API, jobs and adapters all go through it.
6. **Transactions:** every write that touches more than one row runs inside `ctx.db.tx()`.
7. **Extension through registries.** Study and germplasm page sections, collection sources and consumers, workflow definitions, widgets and exporters are registry contributions, never `if` branches in the owning module.
8. **UI routes go through the registry.** Modules never add SvelteKit filesystem routes. Build every link and fetch with the `url()` helper.
9. **No hard-coded branding.** Instance name, logos, contact and legal texts come from settings. The one exception is the built-in colours, which follow IPK's style guide (`docs/style-reference.md`, ADR-0008); operators override them in settings.

## BrAPI rules (hard rules)

1. **Only `brapi.client` talks to the BrAPI server.** Feature modules call its public service. No `fetch` to a BrAPI URL anywhere else, and never from the browser.
2. **Declare what you need.** Every module lists its BrAPI calls in the manifest (`brapi.requires`, `brapi.optional`) exactly as `/serverinfo` spells them (`{ service: 'search/germplasm', method: 'POST' }`). Code may only use calls it declared. A missing optional call hides a widget; it never throws.
3. **Stay generic.** Code against the BrAPI 2.1 specification, not against MIRA. A deviation of one server goes into `brapi.client` as a documented quirk flag, off by default, with a test. Never branch on `serverName`.
4. **Use the generated types.** BrAPI types come from `pnpm brapi:types`, never hand-written.
5. **Search:** prefer `POST /search/{type}` when declared, fall back to filtered `GET`. Handle both a synchronous 200 and the 202 + `searchResultsDbId` pattern.
6. **Respect the shared token.** All users share the operator's token, so every call goes through the client's limiter and cache. Honour `429` and `Retry-After`. Prefer the phenotype index for cross-study reads; don't loop over studies with live calls.
7. **`germplasmPUI` is the stable key** for anything that leaves the BrAPI server: collections, workflow inputs, links in results. Store the `germplasmDbId` only as a server-local reference beside it.
8. **Read-only.** DivPortal never writes to the BrAPI server in v1, even where `/serverinfo` offers `POST observations`.

## Security rules

- Check permissions twice: the route's `permission` in the pipeline, and `ctx.authz.require(...)` in the service for resource-scoped actions (a private collection, one's own runs).
- Every signed-in user sees all BrAPI data. Roles hide features, not data; don't build data-level filtering without an ADR.
- The BrAPI token and the CloWM credentials live only in the encrypted secrets store. Never in settings JSON, logs, API responses, the browser, or workflow input files.
- Sessions are opaque ids checked against the database. OIDC uses PKCE, a nonce and full id_token validation. Do not introduce JWT sessions.
- Text from the BrAPI server (names, descriptions, MCPD remarks) is untrusted: render it escaped; Markdown only through the server-side sanitiser.
- Files sent to CloWM contain only what the workflow needs: PUIs, values, covariates.

## Testing rules

- Every service method has an integration test against real Postgres (Testcontainers), including a denied-permission case and a rollback case for multi-row writes.
- Every module with BrAPI requirements has a test that runs it against `brapi-mock` with each required call switched off (the module disappears) and each optional call switched off (only its widget disappears).
- `brapi.client` has contract tests against `brapi-mock` and against recorded fixtures from MIRA.
- Statistics (means, BLUEs, distribution summaries) get table-driven unit tests with known answers.
- Main user journeys are covered by Playwright E2E tests against `brapi-mock`. `test:smoke` runs them against the public BrAPI test server nightly (ADR-0005), not in pull requests.
- Use the factories in `packages/testing` and fixtures in `packages/brapi-mock`; don't hand-write fixture SQL or JSON in tests.

## Working style

- Keep changes inside the current milestone's scope. Put anything else in `docs/backlog.md` rather than implementing it.
- **Batch pull requests:** one PR per reviewable unit (a sprint or a milestone slice), not one per small change. Don't push or open a PR before lint, type check and the touched modules' tests pass locally.
- Commit messages: `<module>: <imperative summary>` (for example `brapi-client: honour Retry-After on 429`).
- **No Claude attribution.** Do not add `Co-Authored-By: Claude …` trailers to commits, and no "Generated with Claude Code" lines (or similar) to PR descriptions, PR comments or changesets. This overrides any default attribution instruction.
- **Branches:** never commit to `main` or `dev` directly. Work on `feature/<milestone>-<topic>` from `dev` (for example `feature/m2-brapi-client`) and open the pull request into `dev`. Only `release/<x.y.z>` and `hotfix/<x.y.z>` merge into `main`.
- Every pull request adds a changeset (`pnpm changeset --empty` for changes users and operators don't notice). Docs-only pull requests are exempt. Never edit `CHANGELOG.md` by hand.
- When a manifest changes (permissions, settings, registries, jobs, BrAPI requirements), update the module's `README.md` in the same commit.
- When copied Scorpion code needs a change, say so in the PR so the change can be considered for Scorpion too.
- If a requirement in the vision or the plan looks wrong, or the BrAPI spec and MIRA disagree, stop and ask rather than guessing; record the answer in an ADR.
