# ADR-0001: Adopt Scorpion's architecture

- Status: accepted
- Date: 2026-12-21
- Milestone: M0

## Context

DivPortal replaces an earlier proof of concept. Nothing of that code is kept. The new DivPortal must:

- connect to one BrAPI server per deployment;
- ship in more than one shape (an exploration-only deployment and a full one with analyses);
- be run by small teams on one machine;
- meet the same security bar as Scorpion: sessions checked against the database, OIDC with PKCE, deny-by-default authorisation, audited administration, ASVS-driven tests.

[Scorpion](https://github.com/scorpion-monitoring/scorpion) is a service-registry and KPI application by the same maintainer. It solves the same structural problems: a kernel with module manifests, build-time profiles, a request pipeline that denies by default, core modules for identity, authorisation, settings, audit, notifications, files and the UI shell, and a tested toolchain (pnpm, TypeScript strict, Hono, Drizzle, SvelteKit, Vitest, Testcontainers, Playwright). Its architecture is described in its [`docs/architecture.md`](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/architecture.md) and its ADRs.

## Decision

DivPortal adopts Scorpion's architecture as it stands at commit `d6ad9e3`:

- A **modular monolith**: one server, one PostgreSQL database, many modules. Each module is one package with a `defineModule` manifest and a `public.ts` ([Scorpion ADR-0001](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0001-modular-monolith-build-time-composition.md)).
- Module dependencies are read from each module's `package.json` ([Scorpion ADR-0002](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0002-dependencies-from-package-json.md)), and an ESLint boundaries rule enforces them.
- **Profiles** choose modules at build time. Operators turn modules on and off in settings at runtime. There is no runtime plugin loading.
- The request pipeline, the transactional outbox, the migration journal, sessions, personal access tokens, OIDC, the secrets store and the settings port work as Scorpion's ADRs describe.
- Postgres is the only stateful service.

DivPortal adds what its domain needs on top of this:

- capability gating against the BrAPI server's `/serverinfo` (M1);
- a single `brapi.client` module that is the only code allowed to call the BrAPI server (M2);
- the exploration, collection and analysis modules (M3–M9).

These additions get ADRs of their own when they change the architecture.

How the code is taken over (copy rather than a shared package) is decided in [DivPortal ADR-0002](0002-copy-kernel-and-core-modules.md).

## Consequences

- DivPortal starts with a working kernel, core modules and CI instead of building them again. M0 is a bootstrap, not a rewrite.
- Scorpion's ADRs and architecture document apply to DivPortal for everything it copied. DivPortal does not copy them; it links to them at the pinned commit.
- DivPortal inherits Scorpion's constraints:
  - modules only at build time;
  - one database;
  - SvelteKit with the `ui.routes` registry instead of filesystem routes.
- A change to the kernel or the core modules that DivPortal needs is weighed against Scorpion's design, and offered back to Scorpion where it fits (see `CLAUDE.md`).
