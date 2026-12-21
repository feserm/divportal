# Backlog

Work that came up outside the current milestone's scope. Each item names where it came from. Move an item into a milestone in `implementation.md` before working on it.

## From M0 (repository bootstrap)

- **Public API (v1).** The `/api/v1` mount, token scopes, CORS, `/docs`, the Scalar reference and the `public-api` module are kept from Scorpion, but DivPortal has no v1 data route yet; Scorpion's came from its domain modules. Decide whether DivPortal offers a public API and which routes it has. With the first v1 route, bring back the two E2E tests removed in M0:
  - the reference journey: make a token, call the API from the reference, check the audit trail and the logs;
  - the browser CORS flow.

  The helpers `callFromReference` and `browserState` in `apps/web/e2e/support/reference.ts` are kept for them.

- **Dashboard widgets.** The dashboard keeps its grid, its settings form and the administration cards of the core modules. Scorpion's analytics widgets left with its KPI modules, so a plain user's dashboard is empty. Add DivPortal widgets (recent studies, my collections, my runs) with the modules that own the data, and an E2E test of a dashboard with them.
- **Wide pages.** Only the start page uses the full width (`WIDE_PAGES` in `apps/web/src/routes/+layout.svelte`). Add the germplasm and trial-result tables there when their pages arrive (M4, M5).
- **Repository address in the footer.** The footer names the software and its licence, but does not link to a repository until the remote exists (`apps/web/src/lib/software.ts`, `url: undefined`). Set it once the repository has a public address.
- **Public README links.** `README.md` and the module READMEs link to Scorpion's documents at the pinned commit. Replace them with DivPortal's own documents where DivPortal writes one (architecture overview, security notes).
- **Security documents.** Scorpion keeps `docs/security/*` (ASVS mapping, authentication, threat model) and an ASVS impact workflow; DivPortal copied only the generated route table (`docs/security/authorization.md`). Decide which security documents DivPortal maintains and whether the ASVS workflow comes back.
- **Documentation export and screenshots.** Scorpion's documentation export (Scorpion ADR-0047) and its documentation screenshots were left out. Bring them back if DivPortal publishes operator or user documentation from the code.
- **Demo data.** Scorpion's demo seed (Scorpion ADR-0046) was removed with its domain. A DivPortal demo would come from `brapi-mock` fixtures (M2), not from seeded tables.
- **Vocabulary journey.** No module of `full` declares a vocabulary in M0, so the E2E test that adds, relabels, deactivates and removes a term (and the accessibility check of the term editor) was replaced by a check of the empty page. Editing stays covered by the route and service tests over a fixture module. Bring the journey back with the first DivPortal module that declares a vocabulary.
