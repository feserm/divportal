# ADR-0002: Copy the kernel and core modules instead of sharing a package

- Status: accepted
- Date: 2026-12-21
- Milestone: M0

## Context

[DivPortal ADR-0001](0001-adopt-scorpion-architecture.md) adopts Scorpion's architecture. The kernel, the core modules and the toolchain exist in Scorpion's repository. DivPortal can take them over in two ways:

1. Share them as published packages that both projects depend on.
2. Copy them once and let DivPortal own the copy.

Sharing would mean extracting packages from Scorpion and versioning them, and the two products would have to agree on every change to the kernel and the core modules. Nobody does that work today, and DivPortal's needs (capability gating, BrAPI) are still unknown in detail. Copying is cheap now. Its cost is drift: a security fix in Scorpion has to be ported by hand (see the risk table in `docs/implementation.md`).

## Decision

DivPortal **copies** the code once, without Scorpion's git history, and owns the copy. A shared package can be reconsidered after Gate 3 (`implementation.md` §7).

### Source

- Repository: <https://github.com/scorpion-monitoring/scorpion>
- Commit: `d6ad9e377120f57f70c095a88545b19df53e2320` on `main`, 2026-12-16 ("Merge PR #240 release/0.23.1"), which was the head of Scorpion's `main` on the day of the copy.
- Licence: ISC, by the same copyright holder. The notice is kept in `LICENSE` and `THIRD_PARTY_NOTICES.md`.

Links to Scorpion's documents in this repository point at this commit.

### Copied

- **Workspace and toolchain:**
  - `package.json`, `pnpm-workspace.yaml`, the `tsconfig*` files;
  - `eslint.config.js` with the module boundary rule, `tools/eslint-plugin` and `tools/lint-fixtures`;
  - Prettier, `.editorconfig`, `.nvmrc`, `.gitignore`, `.dockerignore`, `drizzle.config.ts`;
  - the Vitest, Testcontainers and Playwright configuration, `.changeset/` and `scripts/`;
  - `docker/Dockerfile` with its `PROFILE` argument, and `docker-compose.dev.yml`;
  - `.github/` (CI, Dependabot, the setup action, the audit allow-list, CODEOWNERS and the pull request template);
  - `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `THIRD_PARTY_NOTICES.md`.
- **Packages:** `kernel`, `contracts`, `ui-kit`, `testing`, `sanitize` and, in part, `integrations` (see below).
- **Apps:** `apps/server` and `apps/web`.
- **Modules:** `core-identity`, `core-authz`, `core-settings`, `core-audit`, `core-ui-shell`, `core-notifications`, `core-blob` and `public-api`, with their tests and migrations.

#### Why `core-notifications`, `core-blob` and part of `integrations` came too

The plan left `core.notifications` and `core.blob` out. During the M0 mapping, three hard dependencies of `core.identity` turned up:

| Dependency              | Used for                                                                                                                                                                                                                                 | Decision                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `core-notifications`    | Every mail of identity (password reset, registration and approval, email change, mail-confirmed OIDC linking, security notices), the inbox and its clean-up. Identity depends on it in its `package.json` (Scorpion ADR-0012, ADR-0019). | Copied                                                                      |
| `core-blob`             | Avatars, and the branding logos of `core.settings` (`POST /files`, Scorpion ADR-0018)                                                                                                                                                    | Copied                                                                      |
| `packages/integrations` | The breached-password check of identity (ASVS 6.2.4, 6.2.12) and the address-range table that the notifications webhook uses                                                                                                             | Kept, but only `pwned-passwords.ts` and `address-range.ts` with their tests |

Dropping any of them would have removed features from identity, so the maintainer chose to copy them (2026-12-21). Because `core.notifications` sends mail, the development compose file keeps Mailpit beside Postgres. `docs/implementation.md` (M0) is updated to match.

#### Why `public-api` came too

The plan listed `public-api` among Scorpion's domain modules, but it holds no domain: no table, no data and no permission. It serves `GET /api/v1/openapi.json`, the document of whatever v1 routes the loaded modules register, and holds the settings for the v1 CORS allow-list and the document's title, description and contact. The copied pipeline (`apps/server/src/pipeline/cors.ts`) reads its `corsOrigins` setting, and the copied `/docs/reference` page (Scalar) loads its document. Without it the reference page could not load and v1 CORS would be fixed to same-origin. The maintainer chose to copy it as is (2026-12-21), with its contract test, the v1 contract-test harness of `packages/testing` and the walker test that requires a contract test for every v1 route. Both profiles carry it. Its route test keeps the fixture route `fix.v1` and no longer expects Scorpion's registry routes.

### Left out

| Left out                                                                                                                                              | Why                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scorpion's domain modules: `bibliometrics`, `denbi-srp`, `kpi-*`, `matomo`, `osiris`, `registry-*`                                                    | Scorpion's domain                                                                                                                                     |
| The SPDX, DOI, OpenAlex, OSIRIS and SRP adapters of `packages/integrations`                                                                           | Used only by those modules                                                                                                                            |
| `tools/migrate-legacy`, the legacy migration and its account claim (Scorpion ADR-0052, ADR-0053)                                                      | Scorpion's import from its predecessor. DivPortal carries nothing over from its proof of concept.                                                     |
| The demo seed (Scorpion ADR-0046): `seed` command, kernel hook `demoSeed`/`runDemoSeed`, identity's seed                                              | It seeded Scorpion's domain. Demo data for DivPortal will come from `brapi-mock` fixtures (backlog).                                                  |
| The documentation export (Scorpion ADR-0047), `docs:export`, the journeys reader, documentation screenshots (`docShot`, `scripts/check-doc-shots.ts`) | Built for Scorpion's knowledge base (backlog)                                                                                                         |
| `tools/asvs-report`, `security:asvs`, the workflow `asvs-impact.yml`, the CI job `ASVS assessments`                                                   | They check Scorpion's ASVS assessment files, which were not copied (backlog). ASVS-tagged tests stay.                                                 |
| Matomo tracking in the web app                                                                                                                        | It served the `matomo` module                                                                                                                         |
| `docs/` (sprint plans, specifications, ADRs), `CHANGELOG.md`, `.mcp.json`, `.claude/`                                                                 | Scorpion's own history. The four skills in `.claude/skills` all need the code-review-graph MCP server configured in `.mcp.json`, so none were copied. |
| The profiles `core-only`, `denbi`, `nfdi`, `registry`                                                                                                 | Replaced by `full` and `explore`                                                                                                                      |

### Changes to the copied code

Grouped by area. The commits on `feature/m0-bootstrap` hold the details.

**Rename.**

- `@scorpion/*` became `@divportal/*`, the CLI `scorpion` became `divportal`, and `SCORPION_*` variables became `DIVPORTAL_*`.
- So did the Docker image and compose names, the database names of development and tests, cookie and header names, metric names, theme ids (`divportallight`, `divportaldark`) and the OpenAPI titles.
- The labels of the secrets store's key derivation (`divportal.secret.v1`, `divportal.secrets.key-id.v1`) changed too. Secrets encrypted by Scorpion cannot be read, which does not matter because DivPortal has no deployed database.
- Comments in copied code keep their wording otherwise.

**Branding.**

- The default branding is neutral: instance name "DivPortal", no logo, no contact or legal texts.
- Scorpion's built-in logos and favicon were removed (`apps/web/src/lib/builtin-logos.ts` and the PNGs). The header shows only the instance name until an operator uploads a logo, and the page declares an empty icon.
- The footer still names the software and its licence (Scorpion ADR-0050). It does not link to a repository until DivPortal has a public address, and it links the licence to its SPDX page.
- The fixed password context words became `DivPortal`, `BrAPI`, `IPK`.

**Kernel.** The `demoSeed` manifest field, `runDemoSeed`, `DemoSeedContext` and `DemoSeedRefused` were removed.

**core.identity.**

- The account claim was removed: the table `identity_account_claim`, `createClaimableAsSystem`, `claimOfAsSystem`, and the claim branch of the OIDC callback. A first sign-in with an address that an account holds now always takes the mail-confirmation path. `identity.authMethod.linked@1` has `via: 'email' | 'profile'`.
- The demo seed was removed.
- **Migrations regenerated** as one initial migration, `0000_identity_tables.sql`: Scorpion's chain held `0012_account_claim` and a migration that touched another module's tables. The result was compared with Scorpion's chain (minus the claim) in Postgres 16 with `pg_dump`. Apart from the claim table, the schemas are identical except for the column order of two tables. The tests of the old chain (`bootstrap-migration`, `session-migration`) were removed. Their table-ownership check moved to `scripts/table-ownership.test.ts`, and its list of exceptions is now empty.

**core.settings.** The built-in vocabularies (service stage, thematic category, necessity, sender type, aggregate) were removed. The vocabulary mechanism stays, and modules declare their own vocabularies. The other migrations of the kept modules are unchanged.

**core.audit.** The decisions for the events of the removed modules were removed, and so were its optional peers among them.

**core.notifications.** The onboarding templates and the barrel of shipped domain templates were removed. The module registers the system templates.

**core.ui-shell.**

- The start page texts are DivPortal's (explore, collect, analyse).
- The catalogue pages left the list of public pages.
- The dashboard no longer provides Scorpion's analytics read store.

**ui-kit.**

- Removed components: `DashboardDefaults`, `ServiceChoice`, `JsonLd`, `ImageBlock`, the analytics read store, and the `service` and `category` fields of the widget settings form.
- The service sections of `wizard-extensions` were removed. The field widgets and step conditions of that registry stay.

**Web app.**

- Only the start page is a wide page.
- The JSON-LD exception of the `{@html}` lint rule was removed, so the rule now holds everywhere.

**Public API.** The `/api/v1` mount, scopes, CORS, `/docs`, the Scalar reference and the `public-api` module stay, but no v1 data route does (they all came from domain modules). The reference therefore shows an empty API. Two E2E tests that called v1 data routes were removed until DivPortal has a public API (backlog).

**Tests.**

- Tests of removed features were removed.
- Fixtures that used Scorpion's domain as an example now use DivPortal's planned module ids (`brapi.core`, `brapi.germplasm`, `collections`, …) or neutral names.
- Personal data in test fixtures was replaced by fictional names.
- **The suite was triaged** at the maintainer's request (2026-12-21: "not every bit needs to be covered in tests"). Scorpion tests exhaustively; DivPortal keeps what `CLAUDE.md` and the definition of done require (per service method the main path, a denied case and a rollback case for multi-row writes; 422 on invalid input) and security-critical behaviour (sessions, CSRF, OIDC, passwords, rate limits, authorization, secrets, the sanitiser, redaction). Tests of trivial code and wording, the same behaviour at a second layer, long tables of near-identical inputs, and meta-tests of conventions were removed. Unit and integration tests went from about 2,860 cases to about 1,400, and Playwright from 512 tests to 127: the base-path project runs only the tests tagged `@base-path`, the component harness checks each component once with axe in the light theme, and the second fresh stack is gone. CI runs three unit and two end-to-end shards instead of six and four. A Scorpion test that DivPortal dropped is no reason to drop a fix when porting.

**CI.**

- The image matrix and the publish matrix are `full` and `explore`.
- The jobs `Doc screenshots`, `Docs export`, `Release assets` and `ASVS assessments` were removed.
- `codeql.yml`, `scorecard.yml` and `screen-reader.yml` (with its Guidepup specs and dependencies) were dropped: the maintainer chose to keep CI to the one `ci.yml` workflow (2026-12-21).

### ADR numbers in copied code

Copied code and the module READMEs cite Scorpion's ADRs by bare number (`ADR-0015`, `ADR 0027`). They were left as they are, so that copied files stay close to Scorpion and fixes port cleanly. In DivPortal, **a bare ADR number in copied code means Scorpion's ADR**. DivPortal's own ADRs are cited as `DivPortal ADR-NNNN`, here and in new code. Links in READMEs that pointed into Scorpion's `docs/` now point at the pinned commit. The same goes for a path under `docs/` that a copied code comment names and that DivPortal does not have (`docs/architecture.md`, `docs/ui-style-guide.md`, `docs/security/authentication.md`, …): it means Scorpion's document at the pinned commit.

### Porting fixes from Scorpion

- On each DivPortal release, the maintainer reviews Scorpion's changes since the recorded commit (`git log d6ad9e3..main` in Scorpion), at least every security fix and every change to `packages/kernel`, `packages/contracts`, `apps/server/src/pipeline`, `core-identity` and `core-authz`, and every Scorpion security advisory.
- A fix that applies is ported in a pull request named after it (`<module>: port Scorpion <commit or advisory>`), with the Scorpion commit in the description.
- After a port, this ADR is not edited. Instead, `docs/scorpion-sync.md` records the newest Scorpion commit that has been reviewed. That file is created with the first review.
- In the other direction, a DivPortal change to copied code is named in its pull request so it can be offered to Scorpion (`CLAUDE.md`).

## Consequences

- DivPortal can change the copied code freely, and nothing outside DivPortal breaks.
- Security fixes are ported by hand. This risk is managed by the review above and stays in the risk table of `implementation.md`.
- Keeping copied files close to Scorpion (comments, ADR numbers, file layout) makes ports easier. A change to copied code should not rewrite it more than it needs.
