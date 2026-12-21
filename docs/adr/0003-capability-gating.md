# ADR-0003: Capability gating from /serverinfo

- Status: accepted
- Date: 2026-12-21
- Milestone: M1

## Context

DivPortal connects to one BrAPI server per deployment, and servers offer different subsets of BrAPI 2.1. MIRA 0.6.0 offers 16 calls. A module that needs a call the server does not offer must not appear. A part of a module that needs an optional call must disappear on its own while the rest of the module stays (`docs/implementation.md`, M1; `CLAUDE.md`, BrAPI rule 2).

Operators also need to switch optional modules off at runtime. The kernel copied from Scorpion (DivPortal ADR-0002) chooses modules only at build time (profiles). It has no notion of capabilities and no runtime switch. M1 builds both.

Capabilities change while the server runs: M2's job re-reads `/serverinfo`, the operator presses "re-check", or the BrAPI server is upgraded. So gating cannot be decided once at boot. Routes stay mounted, and every exposure point asks for the current state.

## Decision

### 1. The call type lives in `packages/contracts`

A BrAPI call is a `{ service, method }` pair, spelled as `/serverinfo` spells it: `{ service: 'search/germplasm', method: 'POST' }`.

- `@divportal/contracts/brapi` exports the Zod schema `brapiCallSchema`, the type `BrapiCall` and `formatCall()` (`POST search/germplasm`, used in messages and on the operator page).
- `contracts` is chosen because the kernel, `brapi.client`, feature modules and the web app all import it already. The operator page's API answer carries calls, so the OpenAPI schema needs the type too.
- Matching (section 2) and the registry (section 3) live in the kernel, which re-exports the type.

Manifest spelling:

- `service` has no leading or trailing slash and no `/brapi/v2` prefix.
- Path parameters keep the specification's braces: `studies/{studyDbId}`.
- `method` is one of `GET`, `POST`, `PUT`, `DELETE`, in upper case.

`validateManifest` refuses any other spelling, so a module never depends on normalisation.

### 2. Matching: when a call counts as offered

A call `{ service, method }` is offered when `/serverinfo` lists an entry where all of these hold:

1. **Service.** The services are equal after normalising the server's spelling:
   - leading and trailing slashes are stripped;
   - a leading `brapi/v2/` is stripped;
   - every path parameter compares equal to any other (`{studyDbId}` matches `{id}`), so only the position of a parameter counts, not its name.

   Comparison is otherwise exact and case-sensitive. `studies` does not match `studies/{studyDbId}`, and `search/studies` does not match `studies`.

2. **Method.** `method` is in the entry's `methods`, compared case-insensitively.
3. **Version.** The entry's `versions` contains a `2.x` version (`2.0` or `2.1`), or the entry has no `versions` at all. An entry that lists only `1.x` versions does not count. DivPortal codes against 2.1, and 2.0 calls are wire-compatible for the reads DivPortal makes. Refusing a server that says `2.0` would hide modules for no gain. Requiring `2.1` exactly is the stricter alternative (see the open questions).

Several entries for the same service (one per version, or one per method) are merged.

The rules are generic. Nothing branches on `serverName` or any other field that names a server (BrAPI rule 3). A server that spells calls in some other way needs a quirk flag in `brapi.client` (M2), which normalises its answer before it reaches the registry.

### 3. The capability registry in the kernel

- **The kernel owns a `CapabilityRegistry`.** It holds the latest **snapshot**: the set of offered calls, plus when the snapshot was taken and where it came from.
- **A source fills it.** The kernel declares the registry `kernel.capabilitySource`, with at most one entry, the same pattern as `kernel.settingsStore`. An entry is `{ read(): Promise<CapabilitySnapshot | undefined> }`. `undefined` means "not answered yet".
- **The static source.** M1 ships `createStaticCapabilitySource(calls)` in the kernel, for tests and development. It has a `set(calls)` method, so a test can change the capabilities while the server runs. No profile contributes a source in M1.
- **The /serverinfo source.** M2's `brapi.client` contributes the real source. It answers from the latest `/serverinfo` that its job stored in `brapi.client`'s own table, so every process sees the same answer.

**Before a source has answered, the registry fails closed.** With no source, or a source that answers `undefined`, every call counts as not offered:

- every module with `brapi.requires` is unavailable, and its reason is "capabilities not known yet";
- every widget that declares an optional call is hidden;
- modules without `brapi` requirements are never affected.

Once a source has answered, a later error keeps the last snapshot. A temporary failure to reach the BrAPI server does not make modules flicker. Keeping that snapshot is the source's job, which in M2 means `brapi.client` keeps the last good `/serverinfo`.

**How a change reaches a running server.** The registry reads the source at most every 5 s (the same lifetime as the settings cache, configurable for tests) and caches the snapshot in each process.

- `ctx.capabilities.refresh()` empties that cache in the calling process at once. M2's job and "re-check" button call it.
- Other processes (the web process when the job runs in `divportal worker`) see the change within the cache lifetime, because the source is backed by the database.
- No restart is needed, and no extra service (no LISTEN/NOTIFY, no Redis).

### 4. Module states

Each loaded module is in exactly one state:

| State         | Meaning                                                                                          | Reasons listed                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `on`          | Offered to users                                                                                 | Optional calls that are missing, with the widgets they hide                                |
| `off`         | Switched off by the operator (section 6)                                                         | Also any missing calls, so the operator knows switching it on would not help               |
| `unavailable` | A required call is missing, capabilities are not known yet, or a required dependency is not `on` | Each missing call; `capabilities-unknown`; or `dependency` naming the module and its state |

The state is worked out in this order:

1. **The profile.** Only loaded modules have a state.
2. **The operator's switch.** It counts only for switchable modules.
3. **Required BrAPI calls.**
4. **Required dependencies.** They are taken in dependency order, so a module whose required dependency (`dependencies` in `package.json`) is `off` or `unavailable` is `unavailable` with reason `{ kind: 'dependency', module, state }`. This propagates down the chain.

Optional dependencies (`peerDependencies`) do not propagate. A module checks an optional dependency's state through `ctx.modules` (section 7) and hides what it needs it for.

The service is the kernel's `ModuleStates`. It is a pure function of the profile, the switch values and the snapshot, and it is cached with the snapshot (section 3).

### 5. What "not on" means at runtime

All routes stay mounted. A module that is `off` or `unavailable` is hidden as follows.

**Requests.**

- A new pipeline step, **2b "module gate"**, runs after the audit hook and before the rate limit and authentication. It answers every route of a module that is not `on` with the same 404 problem+json that the not-found handler gives an unknown path.
- A caller cannot tell a disabled module from one that does not exist, and is not charged a rate-limit token for it.
- The audit hook still records the attempt.
- It applies to both surfaces (`/api/internal` and `/api/v1`).
- The server's own routes (`/healthz`, `/readyz`, `/metrics`) and the core modules are never gated.

**Pages, menu entries and widgets.** The shell's navigation service drops every `ui.routes`, `ui.nav` and `ui.widget` entry that a module which is not `on` contributed. A page that is not in the navigation's `routes` list cannot be opened (the catch-all already checks that list). A dashboard tile of a hidden widget is treated like a tile whose widget the person has lost permission to see: it is left out when the dashboard is read.

**Registries.** Other registries owned by feature modules (study page sections, collection sources, exporters from M3 on) are filtered the same way by their owners. They use `ctx.registryEntries(name)`, which returns each entry with the module that contributed it (section 7).

**Jobs.**

- A job of a module that is not `on` does not run. The worker records the run as skipped (`result: { skipped: 'off' | 'unavailable' }`) and completes it without a retry.
- This covers both scheduled runs and enqueued ones.
- A scheduled job catches up at its next run once the module is `on` again.

**Event handlers keep running.** Deliveries keep a module's own data consistent, and a delivery that is skipped can never be replayed. A handler that needs a BrAPI call still goes through `brapi.client`, which refuses a call that is not offered (M2).

**Not gated:**

- CLI commands, which are operator tools;
- `system.ready` handlers;
- a module's services called by another module. A module that requires it is gated with it (section 4). A module that has it as an optional dependency checks its state.

**The About page** shows each module's effective state (`on`, `off`, `unavailable`) but no reasons. Every signed-in user may read it, and the reasons belong to the operator page.

### 6. The runtime switch

**Storage.**

- The switch is a table of `core.settings`: `settings_module_switch (module_id primary key, enabled boolean, changed_at, changed_by)`. A missing row means `enabled`.
- It is not a key in each module's settings JSON, because then the generic settings form would offer a second way to change it that skips the switchability check.
- It is not a kernel table, because kernel tables hold kernel machinery, and a write needs a permission check and an audit trail, which live in modules.
- `core.settings` contributes a reader to the kernel registry `kernel.moduleSwitch` (`{ read(): Promise<ReadonlyMap<string, boolean>> }`), the same pattern as `kernel.settingsStore`. A profile without `core.settings` has every module switched on.
- The reader uses the settings cache. A write empties it in the writing process, and other processes see the change within 5 s.

**Who may change it.**

- Reading the states needs the existing permission `core.settings.read`.
- Switching needs `core.settings.write`.
- The service checks both with `ctx.authz.require()`, and a test covers a denied switch.
- A switch writes one row and an audit entry (`ctx.audit`) in one transaction, so it gets a rollback test.

**Which modules can be switched.** A module is switchable unless:

- it is a core module (its id starts with `core.`), or
- another loaded module requires it (`dependencies` in `package.json`).

Switchability is fixed by the profile. A request to switch a module that cannot be switched gets a 422 naming the reason. A stored `false` for a module that is not switchable (for example after a profile change) is ignored and shown as a warning on the operator page. Because a required dependency can never be `off`, dependency propagation (section 4) in practice comes from `unavailable`.

In the `full` profile, only `public-api` is switchable in M1. Switching it off makes `GET /api/v1/openapi.json` and the reference page answer 404. The BrAPI modules join from M3 on.

**The operator page.**

- `/admin/modules`, titled "Modules", is a page of `core.ui-shell`. It is linked from the settings overview (`/admin/settings`) and has an administration menu entry.
- It lists every loaded module with its display name, state and reasons. Missing calls are shown as `GET studies`, a dependency as a link to that module's row.
- It has a switch for each switchable module.
- It uses the existing admin page look, `url()` and the English and German catalogues.
- The routes are `GET /api/internal/admin/modules` and `PUT /api/internal/admin/modules/{id}` with body `{ enabled: boolean }`. They belong to `core.settings`, which owns the switch. The listing comes from the kernel's `ModuleStates`.

### 7. Manifest and context API

**Manifest.**

```ts
brapi?: {
  requires?: BrapiCall[];
  optional?: BrapiCall[];
};
```

`validateManifest` refuses:

- a call spelled any other way (section 1);
- a call listed twice in one list;
- a call that is both required and optional;
- a contribution whose `brapi` field names a call that is not in the module's own `brapi.optional`.

The last rule is generic: any registry entry may carry `brapi: BrapiCall[]`, and the kernel checks it against the manifest. In M1 only `ui.widget` accepts the field, and the shell's strict schemas for `ui.routes` and `ui.nav` refuse it.

**Only widgets declare optional calls.** A page or a menu entry exists exactly when its module is `on`. A page that needs an optional call for part of its content shows that part as a widget or section. This keeps "can I open this page?" a question of module state and permission only. Registries added later (study page sections in M3) may accept `brapi` on their entries in the same way.

**`ModuleContext` gains:**

- `ctx.capabilities`:
  - `snapshot()`: the snapshot or `undefined`;
  - `offers(call)`;
  - `refresh()`.
- `ctx.modules`:
  - `state(id)`;
  - `states()`: every loaded module with its state, its reasons, whether it is switchable and the optional calls that are missing.
- `ctx.registryEntries(name)`: like `ctx.registry(name)`, but each entry comes with the id of the module that contributed it.

Other modules read states only through `ctx.modules`, never through the tables of `core.settings`.

### 8. Testing the gating

- The fixture modules for tests are in `apps/server/src/testing/gating-fixture.ts` and in no profile. (The draft put them in `packages/testing`. They moved next to the server's test harness, because a module there would make `packages/testing` depend on the kernel, which already depends on it for its own tests.)
  - `test.gating` requires `{ service: 'studies', method: 'GET' }` and has `optional: [{ service: 'seasons', method: 'GET' }]`. It has one route, one page with a menu entry, one widget with no optional call and one widget that needs `seasons`.
  - `test.unmet` requires `{ service: 'observationunits', method: 'GET' }`, which the static source of the E2E stack never offers.
  - `test.capabilities` contributes the static source.
- **Integration tests** load them beside the core modules.
- **The E2E stack** needs them in a running server. Profiles are fixed at build time, and there must be no runtime module loading in production.
  - So a separate E2E stack, `gating`, starts its API from a test entry point, `apps/server/src/testing/e2e-gating-server.ts`. It adds the fixtures to the generated sources of `full`.
  - Only the gating spec runs on that stack, so the other specs never see the fixtures.
  - The entry point is never part of an image or a profile.
  - The fixtures have no `./ui` entry. The E2E test finds the menu entry by its link, not by its text.

### 9. Plan wording

The plan's acceptance line writes calls as bare strings (`requires: ['studies']`). The manifest uses pairs, so the line is read as `{ service: 'studies', method: 'GET' }` and `{ service: 'seasons', method: 'GET' }`. The M1 implementation corrects the wording in `docs/implementation.md`.

## Consequences

- A feature module declares its calls once. Routes, pages, menus, widgets and jobs follow without code in the module.
- Every gated request does one in-memory lookup. The state is recomputed at most every 5 s per process.
- A capability or switch change takes up to 5 s to reach another process. That is acceptable for an operator action and a periodic job.
- Before M2, no source is configured. No module of `full` or `explore` declares BrAPI calls, so nothing changes for M1's users.
- Event handlers of a disabled module still run. Modules must not rely on them being skipped.

### Changes to copied Scorpion code

These are named so they can be offered back to Scorpion. All of them are generic except the `brapi` names.

- **kernel:**
  - `ctx.registryEntries()` (registry entries with their contributing module);
  - `ctx.modules` and the runtime switch registry `kernel.moduleSwitch`;
  - skipped job runs for modules that are not on.

  The capability registry and the `brapi` manifest field are DivPortal's own.

- **apps/server:** pipeline step 2b, the module gate.
- **core.ui-shell:** the navigation service filters by module state and by the optional calls of widgets; the About page shows states; the operator page.
- **core.settings:** the switch table, its routes and the `kernel.moduleSwitch` reader.

## Maintainer's answers (2026-12-21)

The draft left five questions open. The maintainer chose the proposal each time:

1. **Versions:** any `2.x` counts, and so does an entry without `versions` (section 2).
2. **Path parameter names:** matched by position only (section 2).
3. **Event handlers** of a module that is not `on` keep running (section 5).
4. **`public-api`** stays switchable. No manifest flag pins it.
5. **E2E fixture:** the API of the E2E stack starts from a test-only entry point. A second fixture module, `test.unmet`, requires a call the static source never offers, so the operator page shows an unavailable module (section 8).
