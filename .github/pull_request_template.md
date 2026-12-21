## What and why

<!-- Milestone (M0–M9), what changes, and why. New runtime dependency? Say why it is needed.
     Copied Scorpion code changed? Say so, so the change can be considered for Scorpion too. -->

## Definition of done

Checklist from [docs/implementation.md](../docs/implementation.md) §1. Tick what applies and
write "n/a" next to the rest.

- [ ] Branch follows the policy: `feature/<milestone>-<topic>` into `dev` (see CONTRIBUTING.md, "Branches")
- [ ] Lint, type check and tests pass (`pnpm check`, `pnpm test`, E2E for affected journeys)
- [ ] Every new route declares a `permission` and has a test for a denied request
- [ ] Every multi-row write runs in one transaction and has a rollback test
- [ ] Every input is validated by Zod; invalid input returns 422 and never 500
- [ ] New tables are prefixed with the module's table prefix and live in the module's schema and migrations
- [ ] BrAPI calls go through `brapi.client` only, and are declared in the manifest (`brapi.requires`, `brapi.optional`)
- [ ] No server-specific code outside a documented quirk flag in `brapi.client`
- [ ] No breaking change in the public OpenAPI diff (or the API version is bumped, with an ADR)
- [ ] Module `README.md` updated: permissions, settings keys, events, registries, jobs, BrAPI requirements
- [ ] Changeset added (`pnpm changeset`, or `--empty`); not needed for docs-only pull requests
