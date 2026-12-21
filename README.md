# DivPortal

DivPortal is a web application for plant genetic resources. Each deployment connects to one [BrAPI](https://brapi.org) server. Researchers can:

- explore trial results, germplasm and studies;
- gather interesting germplasm into collections;
- send collections into analysis workflows (in v1, GWAS with DivAssociate on CloWM).

It is a modular monolith built on the architecture of [Scorpion](https://github.com/scorpion-monitoring/scorpion): one server, one PostgreSQL database and many modules. Deployment profiles choose modules at build time ([DivPortal ADR-0001](docs/adr/0001-adopt-divportal-architecture.md), [ADR-0002](docs/adr/0002-copy-kernel-and-core-modules.md)).

**Status:** milestone M0 (repository bootstrap). The kernel and the core modules (identity, authorisation, settings, audit, notifications, files, UI shell) run under the DivPortal name. The BrAPI modules arrive from M2 on; see [the implementation plan](docs/implementation.md).

## Run it

You need Node 24 (see `.nvmrc`), pnpm 10 (Corepack picks the pinned version) and Docker.

```bash
pnpm i
pnpm dev                  # Postgres and Mailpit in Docker, then the server and the web app (profile `full`)
PROFILE=explore pnpm dev  # another profile
```

`pnpm dev` creates `.env` from `.env.example` and generates a development `SECRETS_KEY`. Open <http://localhost:3000>. On an empty database, the start page asks for the first administrator, using the first-run token the server prints at start-up.

To build and run an image:

```bash
pnpm build --profile full   # tags divportal:dev-full
docker run --rm -p 3000:3000 \
  -e DATABASE_URL=postgres://… -e SECRETS_KEY=… -e ORIGIN=http://localhost:3000 \
  divportal:dev-full
```

The image applies pending migrations when it starts. `.env.example` describes every variable.

The image answers `/healthz` (the process is up) and `/readyz` (the database answers and every migration is applied).

## Check and test

```bash
pnpm check      # lint (with the module boundary rule), format, type check, generated files
pnpm test       # unit and integration tests; needs Docker for Testcontainers
pnpm test:e2e   # Playwright against a stack the tests start themselves
```

## Where to read on

- [`CLAUDE.md`](CLAUDE.md): the rules for working in this repository (module rules, BrAPI rules, security, testing, branches).
- [`docs/implementation.md`](docs/implementation.md): the milestones M0–M9 and the definition of done.
- [`docs/adr/`](docs/adr/): DivPortal's architecture decisions. Copied code and the module READMEs cite Scorpion's ADRs by bare number ([ADR-0002](docs/adr/0002-copy-kernel-and-core-modules.md) explains this convention).
- [`docs/backlog.md`](docs/backlog.md): work outside the current milestone.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md).
- Each package and module has its own `README.md`.

## Licence

ISC, see [`LICENSE`](LICENSE). The kernel and the core modules come from Scorpion, also ISC; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
