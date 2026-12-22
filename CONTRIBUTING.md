# Contributing

Read [CLAUDE.md](CLAUDE.md) first: it holds the module, API, security and testing rules.
This file summarises how work gets into `main`.

## Scope

- Every task belongs to a milestone in [docs/implementation.md](docs/implementation.md). Stay
  inside that milestone's scope.
- Anything outside it goes to [docs/backlog.md](docs/backlog.md) instead of being implemented.
- If a requirement in the product vision or the plan looks wrong, or the BrAPI specification and
  the server disagree, stop and ask. Record the answer in an ADR (`docs/adr/`).
- Add an ADR for every decision that changes the architecture.
- Write issues, pull requests, commit messages, code comments and documentation in English.

## Branches

| Branch            | Created from  | Merged into                  | Purpose                                                                  |
| ----------------- | ------------- | ---------------------------- | ------------------------------------------------------------------------ |
| `main`            |               |                              | Released code only. Every merge is a release and is tagged `v<version>`. |
| `dev`             | `main` (once) |                              | Integration branch. Always green; release branches are cut from it.      |
| `feature/<topic>` | `dev`         | `dev`                        | All regular work: features, fixes, refactoring, docs.                    |
| `release/<x.y.z>` | `dev`         | `main`, then back into `dev` | Prepares a release: `changeset version`, final fixes.                    |
| `hotfix/<x.y.z>`  | `main`        | `main`, then back into `dev` | Urgent fix for a released version.                                       |

- `<topic>` is lower-case kebab case and starts with the milestone where there is one:
  `feature/m2-brapi-client`, `feature/m7-collections-api`. Only `main`, `dev` and the three
  prefixes above are allowed.
- Nobody commits to `main` or `dev` directly. Every change arrives through a pull request with
  CI green. CI checks the branch names and the direction of the merge
  (`scripts/branch-policy.ts`).
- A fix found while stabilising a release goes into the release branch from a
  `feature/*` branch; the release branch carries it back into `dev`.
- Keep feature branches short-lived: rebase on `dev` before opening the pull request. Merge with
  a merge commit, not a squash, so the small commits described below stay intact.
- Delete a branch once it is merged. Release and hotfix history lives on in the tags.
- Dependabot opens its pull requests from `dependabot/<ecosystem>/...` branches into `dev`
  (`.github/dependabot.yml`). The branch policy allows that and nothing else from those branches.
- **Branch protection** for `main` and `dev` (a repository setting that the maintainer applies): changes arrive through pull requests
  only, with the required checks **Lint, type check, test**, **Dependency audit**
  passing; no force pushes, no deletion, and administrators are included, so nobody can bypass the
  rules. Required approvals stay at 0 while there is one maintainer. The release flow already goes
  through pull requests (`release/*` into `main`, then the merge-back into `dev`), so it needs no
  bypass. Do not rename a required job without changing the setting in the same step.
- Public API v1 changes must be additive. A breaking change goes to v2 and needs an ADR.

## Journey specs

The main user journeys are Playwright specs in `apps/web/e2e/journeys/`, one file per journey (`jNN-<slug>.spec.ts`; M0 has
J01 to J04: registration and approval, OIDC sign-in, profile, personal access token). DivPortal's own journeys (explore, collect,
analyse) join them with their milestones.

- **Steps:** one `test.step` per thing a person sees or does, titled as a short imperative sentence that starts with a capital
  letter and has no full stop (`Open the profile`). Setup, calls of the API that stand for fixtures, and assertions about what no
  person sees stay outside a step. A step title is a string literal, never built from a value.
- Edge cases stay in the feature specs (`profile.spec.ts`, `login.spec.ts`, ...), which are not journeys. Shared helpers live in
  `apps/web/e2e/support/`.

## Security assurance

Tests that prove an ASVS 5.0 requirement carry `[ASVS-<chapter>.<section>.<requirement>]` in their title (they came with the
copied core modules). Changes to the security-scoped paths in `.github/CODEOWNERS` request the maintainer's review. Which security
documents DivPortal maintains beyond the generated route table (`docs/security/authorization.md`) is open; see `docs/backlog.md`.

## Drizzle Studio

`pnpm db:studio` opens [Drizzle Studio](https://orm.drizzle.team/drizzle-studio/overview) on the development database (`DATABASE_URL` from `.env`, default
the one `pnpm dev` starts) with the tables of the kernel and of every module, at `https://local.drizzle.studio`. It listens on `127.0.0.1` only (port 4983, or
`STUDIO_PORT`) and refuses `NODE_ENV=production`. **Studio can write to the database**: an edit there bypasses the service layer, the outbox, the audit
log and every validation. Use it to look, not to change data you could change through the app. It is a development tool: `drizzle.config.ts` is in no profile and
in no image, and migrations are still written per module with `pnpm db:generate`. `scripts/drizzle-config.test.ts` fails when a module with a `db/schema.ts` is
not covered by the config.

## Commits

- Small, reviewable commits.
- Message format: `<module>: <imperative summary>`, for example
  `brapi-client: honour Retry-After on 429`. For work outside a module, use the area instead
  (`repo`, `ci`, `docker`, `docs`, `server`, `web`, `testing`).
- When a module manifest changes (permissions, settings, events, registries, jobs, BrAPI
  requirements), update that module's `README.md` in the same commit.
- When copied Scorpion code changes, say so in the pull request, so the change can be considered for
  Scorpion too (DivPortal ADR-0002).
- Every pull request adds a changeset (see below), unless it only changes documentation. CI fails
  a pull request without one.
- Say in the PR description why any new runtime dependency is needed. Never add Redis or
  another stateful service: Postgres is the only required one.

## Changesets and the changelog

`CHANGELOG.md` is generated by [Changesets](https://github.com/changesets/changesets). Never
edit it by hand.

- `pnpm changeset`: pick the package `divportal` and a bump (`patch` for fixes, `minor` for
  features, `major` only for a breaking change), then write a one- or two-sentence summary for
  operators and API users: what changed and what they have to do.
- `pnpm changeset --empty`: for changes nobody outside the team notices (tests, CI,
  refactoring, internal docs).
- Commit the generated `.changeset/*.md` file with your change.
- **Docs-only exemption:** a pull request needs no changeset when every changed file matches
  `docs/**`, `**/*.md` (except `CHANGELOG.md`) or `.github/ISSUE_TEMPLATE/**`. One other file, for
  example a workflow or a script, brings the requirement back. Tests, CI and refactoring still
  need `pnpm changeset --empty`.
- **Dependabot exemption:** a pull request that Dependabot opened (branch `dependabot/*`, author
  `dependabot[bot]`) needs no changeset when it changes only `package.json` files, `pnpm-lock.yaml`,
  `docker/Dockerfile` or `.github/workflows/*.yml`. Anything else in a bot pull request needs one.
- `pnpm changeset:check` runs the same check as CI.
- `pnpm openapi:diff` compares the committed v1 OpenAPI document with the one of the last release tag and fails a breaking
  change (a removed path, field or enum value, a narrowed type, a new required request field, a removed security scheme).
  `--base <ref>` compares with another ref.

The internal `@divportal/*` packages are not versioned separately. The root package
`divportal` carries the one product version, which the image tags use.

## Continuous integration

The `CI` workflow runs its work as parallel jobs, so a run takes as long as its slowest job:

| Job                          | Does                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| `Static checks`              | branch policy, changeset check, `pnpm check`, `pnpm openapi:diff` (v1 compatibility)    |
| `Unit tests (n/3)`           | `pnpm test --shard=n/3`, one JUnit file per shard                                       |
| `End-to-end tests (n/2)`     | Playwright, one JUnit file per shard (the browser download is cached)                   |
| **`Lint, type check, test`** | the gate: succeeds only when the three jobs above did; this is the required check       |
| `Image (...)`                | builds and smoke-tests each profile image beside the tests (needs only `Static checks`) |

The `Smoke test` workflow (`.github/workflows/smoke.yml`) runs `pnpm test:smoke` nightly on `dev` and by
hand: the journey "find a study by location and open it" against the public BrAPI test server (DivPortal
ADR-0005, section 11). It never runs on a pull request and is not a required check. Run it locally with
`SMOKE_BRAPI_URL=https://test-server.brapi.org/brapi/v2/ pnpm test:smoke`; a server that needs a token takes it
from `SMOKE_BRAPI_TOKEN`, which the stack pipes into `set-secret`.

Branch protection requires the gate by name, so the jobs behind it can be split, renamed or
added without a change to the ruleset. When the unit tests near the 20-minute limit of a job,
raise the shard count in `.github/workflows/ci.yml` (the matrix and the `/3` or `/2` in the command);
do not raise the limit. `pnpm test` without `--shard` still runs everything, as before.

## Images in the registry

The `Publish (<profile>)` jobs of the `CI` workflow push the images of `full` and `explore` to the
GitHub container registry, as `ghcr.io/<owner>/<repository>:<tag>`. They run only after the gate and the
`Image (...)` smoke tests passed, never for a pull request, and the job has `packages: write` as the only widening
of the workflow's read-only permissions.

| Event                  | Tags                                                     |
| ---------------------- | -------------------------------------------------------- |
| push to `dev`          | `dev-<profile>` (newest) and `dev-<short sha>-<profile>` |
| tag `v<x.y.z>` on main | `<x.y.z>-<profile>`                                      |

To run one, log in once with a personal access token that has `read:packages`
(`docker login ghcr.io -u <user>`), then
`docker pull ghcr.io/<owner>/<repository>:dev-explore`. A new package is private; in the
package settings on GitHub, link it to the repository and set its visibility. Use the fixed
`dev-<short sha>-<profile>` tag to deploy or roll back to one build.

## Dependency audit

CI runs `pnpm audit:check` (the `Dependency audit` job). It reads the lockfile, runs
`pnpm audit --audit-level high --prod` and fails on a `high` or `critical` advisory in a production
dependency. `moderate` and `low` advisories are listed and never block. An advisory can appear
overnight and fail a pull request that touched nothing: update the dependency, or, if no fixed
version exists, add an entry to `.github/audit-allowlist.json`:

```json
{
  "entries": [
    {
      "id": "GHSA-xxxx-xxxx-xxxx",
      "package": "name",
      "reason": "Why the advisory does not apply or cannot be fixed yet (at least 20 characters).",
      "expires": "2026-12-31"
    }
  ]
}
```

Every entry needs a reason and an expiry date. An expired entry fails the check, so the decision is
looked at again; an entry that matches no advisory prints a warning and should be removed.

## Pinned dependencies

Every action in `.github/workflows/` is pinned by its full commit SHA with the release in a trailing
comment, and every `FROM` in `docker/Dockerfile` by digest. `scripts/pinned-dependencies.test.ts`
fails on an unpinned `uses:` or `FROM`, on `curl | sh`, and on `npx` without an exact version. Dependabot
moves tag and SHA (or digest) together. To pin by hand, resolve the SHA from the upstream release
(`gh api repos/<owner>/<repo>/git/ref/tags/<tag>`, and dereference an annotated tag) or the digest from
the registry (`docker buildx imagetools inspect <image>:<tag>`). Never copy one from memory.

## Releases

Each milestone ends with a release. Before `v1.0.0`, a milestone is a `minor` release
(M0 is `0.1.0`) and a fix is a `patch`; do not use `major` before then.

1. Branch `release/<x.y.z>` from `dev`. `<x.y.z>` is the version that
   `pnpm changeset status` announces.
2. Run `pnpm changeset version`. It consumes the pending changesets, sets `version` in the root
   `package.json` and writes `CHANGELOG.md`. Review both and commit
   (`release: v<x.y.z>`).
3. Open a pull request into `main`. CI skips the changeset check for it because it changes
   `CHANGELOG.md`.
4. After the merge, tag the merge commit on `main` with an annotated tag `v<x.y.z>`. The tag
   push builds the profile images and publishes them as `ghcr.io/<owner>/<repository>:<x.y.z>-<profile>`
   (see "Images in the registry").
5. Merge `main` back into `dev`, so `dev` has the new version and changelog.

A hotfix follows the same steps, but starts from `main` as `hotfix/<x.y.z>`: commit the fix
with its changeset, then run `pnpm changeset version`.

A pull request runs the workflows of its base branch. Before a new job becomes a required check
for `main`, the job has to be on `main`, through a release or a hotfix; otherwise every pull
request into `main` waits for a check that never starts. A hotfix that a required check blocks
for that reason carries the job with it.

## Before you push

```bash
pnpm check                                  # lint, format, type check
pnpm test                                   # all packages (needs Docker)
pnpm test --filter @divportal/<package>     # the packages you touched
pnpm test:e2e                               # if a user journey is affected
pnpm test:all                               # unit and e2e at once, the e2e in two runs (one per base path)
pnpm openapi:diff                           # if a v1 route changed: compares with the last release tag
pnpm changeset                              # or: pnpm changeset --empty
```

## Definition of done

See [docs/implementation.md](docs/implementation.md) §1 and the checklist of the pull request template.
