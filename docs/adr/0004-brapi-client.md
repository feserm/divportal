# ADR-0004: `brapi.client`, the one way to read a BrAPI server

- Status: accepted
- Date: 2026-12-21
- Milestone: M2

## Context

M2 builds `brapi.client`: the only code that talks to the BrAPI server (CLAUDE.md, BrAPI rule 1). Every feature module from M3 on reads BrAPI data through it. It also fills the capability registry of [ADR-0003](0003-capability-gating.md) from `/serverinfo`.

Constraints that shape it:

- **One shared token.** All users share the operator's token, and both the web process and `divportal worker` call the server, possibly in several replicas. MIRA 0.6.0 limits a token to **60 requests per minute**, counted in the memory of each MIRA pod. It answers `429` with `Retry-After` above that, and `503` with `Retry-After` when PLANTdataHUB cannot be reached.
- **Read-only in v1** (BrAPI rule 8), except the `POST` of `search/*`, which only reads.
- **Generic.** Code against BrAPI 2.1, never against MIRA (BrAPI rule 3).
- **Postgres is the only stateful service.** That covers the cache, the limiter and the stored `/serverinfo`.
- **The token is a secret.** It must never reach settings JSON, logs, API responses, the browser or job data.

MIRA 0.6.0 facts used below come from its tag `v0.6.0` (`src/routes/[repo]/brapi/v2`, `docs/rate-limits.md`). It offers 16 calls:

- `GET serverinfo`, `GET germplasm`, `GET germplasm/{germplasmDbId}/mcpd`;
- `GET programs`, `GET trials`, `GET studies`, `GET studytypes`, `GET locations`;
- `GET observationunits`, `GET observations`, `GET observations/{observationDbId}`;
- `POST search/germplasm`, `POST search/observationunits`, `POST search/observations`;
- `GET variables`, `GET variables/{observationVariableDbId}`.

## Decision

### 1. Generated types

- **Document.** `Specification/Generated/brapi_openapi.json` of [plantbreeding/BrAPI](https://github.com/plantbreeding/BrAPI), branch `brapi-V2.1`, commit `0a562640f44bce7217b982ec22980b8a47561dda` (2026-07-16). It is the single OpenAPI 3.1 document compiled from the official YAML files: `info.version` 2.1, 135 paths, MIT licence.
  - The tag `V2.1` (2022) has no compiled document, only the YAML parts. The branch commit adds later fixes, such as nullable optional fields.
- **Vendored** at `modules/brapi-client/spec/brapi-2.1.openapi.json`, next to a `SOURCE.md` with:
  - the URL, the commit and the SHA-256 of the file (`52ae330a…`);
  - the licence notice, which also goes into `THIRD_PARTY_NOTICES.md`.
- **Generator.** `openapi-typescript` (already a root dev dependency). The file is written to `modules/brapi-client/generated/brapi.d.ts`: about 1 MB, types only, no runtime code.
  - Feature modules import the types through `brapi.client`'s `public.ts` (`BrapiSchemas['Study']`, `BrapiPaths`). That keeps BrAPI rule 4 and the module boundary rule.
- **Scripts.**
  - `pnpm brapi:types` regenerates the types from the vendored file. It never downloads.
  - Updating the spec means replacing the file and `SOURCE.md` in a reviewed commit.
  - `pnpm generated:check` gains `brapi:types --check`. It fails when the `.d.ts` differs from what the vendored file generates, and when the file's hash differs from `SOURCE.md`.
- **Runtime validation.** Only the **envelope** is validated, with Zod:
  - `metadata`, with `pagination` and `status` optional;
  - `result`, and `result.data` as an array for list calls.

  `/serverinfo` is validated fully (`calls[].service`, `methods`, `versions`), because it feeds gating. Entity fields are **not** validated at runtime. The spec is large, servers fill it unevenly, and a feature module validates the few fields it relies on itself. A body that is not JSON, or has a broken envelope, is the error `invalid-response` (section 2).

### 2. HTTP client

- **No new dependency, and no `openapi-fetch`.** Every request needs the gate of section 3, the limiter, the cache and paging. `openapi-fetch` would only build the URL and carry the types, and both are a few lines against the generated `paths` type. The client is a thin typed layer, `client.get('studies/{studyDbId}', { path, query })`, whose parameter and result types come from `BrapiPaths`.
- **Transport.** Requests go through `node:https` (and `node:http` only where section 9 allows it), with a resolved and **pinned** address, as the notifications webhook already does:
  - the host is resolved once, every address is classified with `@divportal/integrations`' address table, and the connection goes to the checked address. A second lookup (DNS rebinding) never happens.
  - The webhook's pinned request moves from `core-notifications` to `packages/integrations` as `pinnedRequest()`, so both use one implementation. This is a change to copied Scorpion code (named in the consequences).
- **Limits:**
  - connect timeout 10 s;
  - whole-request timeout from the setting `timeoutSeconds` (default 30 s, at most 120);
  - largest accepted body 32 MiB, a constant. The read stops at the limit with the error `too-large`.
  - The caller's `AbortSignal` (a closed browser request, a job timeout) cancels the request.
- **Redirects are never followed.** A `3xx` is the error `redirect`. The bearer token can therefore never go to another origin or be downgraded to `http`. A server that needs a redirect is configured with the address it redirects to.
- **Headers:**
  - `Authorization: Bearer <token>` on every request, `serverinfo` included;
  - `Accept: application/json`;
  - `User-Agent: divportal-brapi-client/<version>` (lower case, like the webhook), which names no instance and no person.
- **Errors.** Every failure is a `BrapiError` with:
  - `kind`: `http`, `timeout`, `network`, `redirect`, `too-large`, `invalid-response`, `not-declared`, `not-offered`, `write-refused`, `busy`, `not-configured`, `address-refused` (section 9) or `query-not-supported` (section 4);
  - the call (`GET studies`);
  - the HTTP `status`, where there is one;
  - `retryAfterSeconds`, where there is one.

  An error **never** carries the token, the URL with its query, a header, or any part of the response body, the server's `metadata.status` messages included. Those are untrusted text and could echo the request. The log line follows the same rule: the call, status, duration, cache hit and attempt, nothing else.

### 3. Who may call what

- **Per-module views, made by the kernel.** A small, generic kernel addition: a manifest may declare `consumerView(service, consumer)`.
  - When module B reads `ctx.deps['brapi.client']`, the kernel's dependency view returns `consumerView(service, { id: 'B', brapi: B's manifest brapi field })` instead of the shared service object, built once per consumer.
  - A module therefore cannot claim another module's declaration. It never passes its own id, and the kernel fills it from the dependency graph it already resolves.
  - Rejected alternative: `client.for(ctx)`, where the caller passes its own context. It needs no kernel change, but the trust rests on the caller, and the client would still need the kernel to read other modules' manifests.
- **Before every request**, the view checks the following, in this order, and refuses with no network traffic:
  1. **Writes are refused** (`write-refused`): any method other than `GET`, except `POST search/{entity}`. This holds even when a module declares a write call and the server offers it (`POST observations` on a MIRA with write-back switched on).
  2. **The call is declared** (`not-declared`) in the consumer's `brapi.requires` or `brapi.optional`, matched exactly as the manifest spells it.
  3. **The call is offered** (`not-offered`): `ctx.capabilities.offers(call)` (ADR-0003, section 2). Before the first `/serverinfo` nothing is offered, so nothing is called. This is what event handlers of a module that is not on rely on (ADR-0003, section 5).
- **`brapi.client` declares no `brapi` requirements of its own.** If it required `GET serverinfo` it could never become available, because nothing is offered before `/serverinfo` has been read. The `/serverinfo` read is its own bootstrap call. It goes through the limiter but not through the declaration check, and it is the only call that does.
- **Switchability.** In M2 no module requires `brapi.client`, so by ADR-0003's rule the operator can switch it off. When it is off:
  - its source answers `undefined`, so gating fails closed;
  - its job is skipped and its routes answer 404.

  From M3 on, the feature modules require it, and it can no longer be switched off. No new manifest flag is needed.

### 4. Search

`client.search(entity, filter, options)` returns an async iterator over the matching items. It decides as follows:

| Declared by the consumer and offered | Request                                               |
| ------------------------------------ | ----------------------------------------------------- |
| `POST search/{entity}`               | `POST`, with the body `{ ...filter, page, pageSize }` |
| only `GET {entity}`                  | `GET`, with the filter mapped to query parameters     |
| neither                              | `not-declared` or `not-offered`                       |

- **The `GET` fallback** maps each search field to its `GET` parameter with a table generated from the spec: for each `<Entity>SearchRequest` field `fooDbIds`, the list call's parameter `fooDbId`. BrAPI 2.1's `GET` parameters take **one value**, so:
  - a filter whose fields each hold at most one value is sent as one `GET`;
  - a filter with several values in one field, and no `POST` search, is refused with `query-not-supported`. The feature module hides what needs it.

  The client never splits a filter into a loop of `GET`s (BrAPI rule 6).

- **`200` and `202`:**
  - A `200` is the first page of results.
  - A `202` carries `result.searchResultsDbId`. The client then polls `GET search/{entity}/{searchResultsDbId}?page=0` until it gets a `200`, and pages through that call.
  - Each poll goes through the limiter.
  - The backoff is 0.5 s, then 1, 2 and 4 s, then every 5 s, up to **60 s in all**. After that the error is `timeout`.
  - A poll that answers `202` again keeps waiting. A `404` ends the search with the error `http`.
- **The polling call is implied by the `POST`.**
  - A consumer that declared `POST search/{entity}`, and was allowed it, may poll `GET search/{entity}/{searchResultsDbId}` for the id the server just returned. It does not declare the polling call, and the call need not be listed in `/serverinfo`.
  - MIRA answers synchronously and does not list the polling call, which the spec allows. A server that answers `202` has to support the `GET`, or the answer would be useless.
  - Requiring the declaration would make every feature module list a call it cannot choose to use.
- **Not cached:** the `202` answer and every poll. The pages of a finished search are cached under the key of the `POST`: its body plus `page` (section 7).

### 5. Paging

- `client.pages(service, options)` iterates over pages and `client.list(service, options)` over items. Both follow `metadata.pagination`:
  - they ask for `page=0, 1, …` with `pageSize` from the setting (or a smaller `options.pageSize`);
  - they stop after the page where `currentPage + 1 >= totalPages`;
  - when `totalPages` is missing, they stop after a short page (`data.length < pageSize`) or an empty one.
- **Page size:** the setting `pageSize`, default 1000 (the spec's and MIRA's default), between 1 and 10,000. With MIRA's 60 requests per minute, large pages are the cheaper way to read.
- **Safety cap:** the setting `maxPages`, default 1000. A call may lower it with `options.maxPages`, and the client refuses to raise it. Reaching the cap ends the iterator with the error `too-large` rather than silently truncating.
- **Token paging** (`nextPageToken`) is **not supported**. In BrAPI 2.1 it is deprecated and survives only in genotyping calls, which v1 does not use. It goes to the backlog.

### 6. The shared token and the limiter

Two limits, because they protect different things:

- **Rate, across processes.** A token bucket in Postgres, in `brapi.client`'s own table `brapi_client_budget`, with one row per base URL.
  - Every request that goes to the server (a cache hit does not) takes a token in one statement. It is the same `INSERT … ON CONFLICT DO UPDATE` refill-and-take as the kernel's rate-limit store, copied rather than shared, because the kernel table belongs to the pipeline.
  - Settings: `rate.perMinute` (default 50) and `rate.burst` (default 5). Every process and replica together stay under MIRA's 60 per minute.
  - When the bucket is empty, the caller waits for the next token.
- **Concurrency, per process.** An in-memory semaphore with the setting `concurrency` (default 4, at most 32) bounds the requests in flight from one process.
  - A cross-process concurrency limit would need an advisory lock held for the length of each request, which ties up one connection per request. The server's limit is a rate, so the rate is what is shared.
- **`Retry-After`, in every process.** A `429`, or a `503` with `Retry-After` (MIRA sends one when PLANTdataHUB is down), sets `paused_until` on the budget row. The statement that takes a token refuses while that time has not passed, so **every process honours the pause, not only the one that saw it**.
  - `Retry-After` is read as seconds or an HTTP date, and capped at 300 s.
- **Waiting.**
  - A request waits for a token or the end of a pause for at most the setting `maxWaitSeconds` (default 20, so a page still answers). Jobs may pass a longer wait.
  - Past the wait, the error is `busy`, which the UI shows as "the BrAPI server is busy, try again".
  - A `429` or `503` is retried after the pause, at most 3 times, for reads only (`GET` and the search `POST`).
  - No other status is retried, and a network error is not retried.
- **Single flight.** Identical requests (same cache key) in one process share one upstream request.

### 7. The Postgres response cache

- **Table** `brapi_client_cache`:
  - `key`: SHA-256 hex, the primary key;
  - `base_url`, `entity`;
  - `body`: the 200 answer's JSON, gzip-compressed, as `bytea`;
  - `bytes`, `created_at`, `expires_at`.
- **Key:** the SHA-256 of:
  - the base URL;
  - the method;
  - the normalised service path (path parameters filled in, no slash at either end);
  - the query, as parameters sorted by name and then value, with empty values dropped and `page` and `pageSize` always present;
  - for a search `POST`, the SHA-256 of the canonical JSON body (keys sorted, `null` and empty lists dropped).

  The token is not part of the key (see the token change below).

- **Lifetime per entity type.** The entity is the first path segment, or the segment after `search/`.
  - Setting `cacheTtlSeconds`, default `{ default: 3600 }`. An entry per entity (`{ observations: 600 }`) overrides it, and `0` turns caching off for that entity.
  - The entity names are checked against the paths of the vendored spec, so a misspelling is a 422.
- **Size bound.** The setting `cacheMaxMegabytes` (default 512). An entry larger than 8 MiB is never stored.
- **Clean-up job.** `brapi.client.cache-prune` runs every hour. It deletes expired rows, then the oldest rows until the table is under the bound.
- **Never cached:**
  - any status other than `200`, so no error, `202` or poll;
  - an answer with a broken envelope;
  - an answer with a `metadata.status` entry of type `ERROR`;
  - `/serverinfo`, which has its own table (section 8).
- **A base-URL change** needs no purge for correctness, because the base URL is part of the key. The old rows age out, or the prune job removes them first, since it deletes rows of other base URLs at once.
- **A token change** purges the whole cache. A new token can see different data (MIRA checks ARC access for the token's owner).
  - `brapi.client` handles `settings.secret.changed@1` for its secret, deletes all rows and enqueues a `/serverinfo` read.
  - A request in flight with the old token can still write one row after the purge. That is accepted: it expires with its lifetime.

### 8. The `/serverinfo` source

- **Table** `brapi_client_serverinfo`, one row per base URL:
  - `calls` (jsonb, as the server wrote them, validated);
  - `server_name`, for display only, never in logic;
  - `taken_at`: the last good answer;
  - `checked_at`: the last attempt;
  - `last_error`: the kind and the status, never a body.
- **Job** `brapi.client.serverinfo`:
  - schedule `*/15 * * * *` in UTC. A new schedule also runs once at start-up (kernel behaviour).
  - It reads `GET serverinfo` and stores the answer.
  - On success it writes `calls`, `taken_at` and `checked_at`, and clears `last_error`.
  - On failure it writes only `checked_at` and `last_error`, so **the last good answer is kept**.
  - Either way it calls `ctx.capabilities.refresh()`.
  - It also runs when the base URL or the token changes (handlers of `settings.changed@1` and `settings.secret.changed@1`).
- **The source** (`kernel.capabilitySource`) answers the row of the **current** base URL:
  - no base URL configured, no row for it, or `brapi.client` not on: `undefined`. Gating fails closed.
  - Otherwise: `{ calls, takenAt, source: <base URL> }`. The base URL is not secret, and a token never goes in it.

  Because it reads the current setting, **a base-URL change fails closed in every process** within the settings cache lifetime (5 s), before any job runs. The rows of earlier base URLs are deleted when the base URL changes.

- **"Re-check" route:** `POST /api/internal/brapi/serverinfo/check`.
  - New permission `brapi.client.check`, held by Admin.
  - The `strict` rate-limit group.
  - A cooldown of 10 s across processes, from `checked_at`. A press within it answers the stored status without asking the server again (found while implementing: the job queued by a change of the base URL may read just before the operator presses the button, and a `429` then would only confuse).
  - It reads `/serverinfo` synchronously, so the operator sees the result at once (15 s timeout), stores it like the job, calls `refresh()`, and answers the new status.
  - It writes an audit entry.
- **Status route:** `GET /api/internal/brapi/status`, with the new permission `brapi.client.status.read` (Admin). It answers:
  - the base URL, and whether a token is set (a boolean);
  - the stored calls and `server_name`, both rendered escaped;
  - `taken_at`, `checked_at` and the `last_error` kind.

### 9. Settings, the token and the address

- **Settings** (`brapi.client`'s Zod schema, generic settings form):
  - `baseUrl`;
  - `pageSize`, `maxPages`;
  - `concurrency`, `rate.perMinute`, `rate.burst`;
  - `timeoutSeconds`, `maxWaitSeconds`;
  - `cacheTtlSeconds`, `cacheMaxMegabytes`;
  - `quirks`.

  `baseUrl` is optional. Without it the client answers `not-configured`, and the source answers `undefined`.

- **The token** is the secret `brapi.client.token` in `core.settings`' encrypted store. The operator sets it on the BrAPI page or with `divportal set-secret brapi.client.token`.
  - Only the transport reads it, with `getSecret()`. The secrets store does not cache, so `brapi.client` keeps the token in the process for 5 s (the bound of settings) and drops it at once when `settings.secret.changed@1` names it. It never enters settings JSON, a log line, an error, an API response, job data, an event or the browser.
  - The status route answers `tokenSet: true|false` only.
- **The base URL is validated in the schema** (so an invalid URL is a 422):
  - an absolute URL with no user info, query or fragment;
  - a path that ends in `/brapi/v2`, which the spec's server URL requires. MIRA's is `https://<host>/<repo>/brapi/v2`;
  - scheme `https`.
- **Private address ranges are refused by default**, with an exception set by whoever deploys, not by an operator in the browser:
  - The environment variable `BRAPI_PRIVATE_HOSTS` (declared in the manifest's `env`) is a comma-separated list of host names or CIDR ranges. Only those may resolve to loopback, private, link-local or unique-local addresses.
  - Metadata addresses (`169.254.169.254`) stay refused even when listed.
  - `http` is accepted **only** for a listed host that resolves to loopback. That is the case for `brapi-mock` in development and E2E, and never for a real server.
  - The check runs twice:
    - on save, as a `settings.check` contribution that resolves the host and answers 422 for a refused address;
    - on every connection, through the pinned transport (section 2), because DNS can change after the save.
- **SSRF risk, written down.** The base URL makes the server send requests, with the token, to an address an Admin chooses. An Admin is trusted with the token anyway, and an error never returns a body, so the remaining risk is a blind request into the internal network.
  - Refusing private ranges unless the deployer lists them limits that risk to hosts the deployment chose.
  - MIRA on an internal network is supported by listing its host, which is a deliberate act in the deployment's configuration.

### 10. Quirk flags

- A quirk is declared in `modules/brapi-client/service/quirks.ts`. Each entry has:
  - a name;
  - a description of the deviation, with the server and version where it was seen;
  - the BrAPI 2.1 behaviour it replaces;
  - the code path it changes: request building, envelope reading or `/serverinfo` normalisation.
- It appears in the settings schema as `quirks.<name>: boolean`, **default `false`**, in the README's quirk table, and it has one test that shows the server's behaviour failing without the flag and working with it.
- Code reads a flag only through `quirks.enabled(name)`. Nothing reads `serverName`, and a lint rule (`no-restricted-syntax` on the identifier `serverName` outside the status view) keeps it that way.
- **M2 ships no quirk.** MIRA 0.6.0 behaves within the spec for the 16 calls, as far as this review found (see the open questions). A quirk is added only with the maintainer's approval.

### 11. `packages/brapi-mock`

- **What it is.** A Hono app (Hono is already a dependency) that serves `/brapi/v2/*` from fixture sets. It answers:
  - list calls, with paging and exact-match filters on the fixture fields;
  - single calls by id;
  - `POST search/{entity}`, with the plural filters;
  - `/serverinfo`, from the switches.

  It is used in-process by tests (`createBrapiMock({ fixtures, token })` returns `{ url, switches, requests, close }`) and from a CLI for E2E and development (`pnpm --filter @divportal/brapi-mock start --port 4010`). It checks the bearer token and answers 401 without it.

- **Switches,** from code or from `POST /__mock/switches` (only on loopback, and only when started with `--control`):
  - `calls: { 'GET studies': false, … }`: a call that is switched off answers 404, and `/serverinfo` leaves it out;
  - `searchAsync: true`: search answers `202`, and the polling call answers `202` once, then `200`;
  - `rateLimit: { after: n, retryAfterSeconds: s }`: after `n` requests it answers `429` with `Retry-After: s`;
  - `delayMs`, for the concurrency test.

  `requests` records every call it got, with the method and path and whether a bearer token came, but not the token itself.

- **Fixture sets:**
  - `fixtures/mira-0.6.0/`, recorded from MIRA: the 16 calls and its `/serverinfo`;
  - `fixtures/minimal/`, hand-curated for unit tests and with every call switchable.

  Both are JSON files of BrAPI objects, not SQL.

- **Recording.** The script `modules/brapi-client/scripts/record-fixtures.ts` (`pnpm --filter @divportal/brapi-client record`) is never run in CI. It lives in `brapi.client`, not in the mock, so it reads through the client's own transport and paging (BrAPI rule 1), and it honours `BRAPI_PRIVATE_HOSTS` like the module.
  - It reads the base URL from an argument and the **token from standard input**, never from an argument or the environment.
  - It reads `/serverinfo` and a bounded sample, all through the paging logic: one program, its trials, up to 3 studies, their observation units and observations (at most 2,000), the variables they use and the germplasm they name (with MCPD), plus locations and study types.
  - It writes the raw envelopes, anonymises them and prints a summary of sizes and counts. The aim is under 2 MB in the repository.
- **Anonymisation for MIRA's data:**
  - Replaced, deterministically, so references stay consistent: person names, e-mails and ORCIDs (study and trial `contacts`, program `leadPersonName`, observation `collector` and `uploadedBy`); the ARC repository path; and every URL that points at the MIRA host or at PLANTdataHUB, which become `example.org`.
  - Dropped: `additionalInfo` values the script cannot classify.
  - Kept: the scientific content, meaning germplasm passports (genebank data that is public in MCPD), variables, values, dates, locations and the `DbId`s.
  - The maintainer reviews the recorded set before it is committed.
  - **The `mira-0.6.0` set is public data** (maintainer, 2026-12-22): the recorded ARC's whole dataset is published with the citation its trial carries (`publicationReference`), so the citation stays as recorded. The replacements above still apply, so that the recorder treats every server the same way.

### 12. The operator page

- **One dedicated page, `/admin/brapi`, titled "BrAPI server".** It is contributed by `brapi.client` (`ui.routes` and an administration `ui.nav` entry, permission `brapi.client.status.read`), in the shell's admin look, with `url()` and English and German messages. It has three parts:
  1. **Connection:** the base URL field and a write-only token field.
     - It saves through the existing routes: `PUT /settings/brapi.client` for the base URL (422 shown at the field) and `PUT /secrets/brapi.client.token` for the token.
     - So it needs `core.settings.write` and `core.settings.secret.write`, which Admin holds.
     - The token field shows only "set" or "not set" and is never filled in.
  2. **Status:** the server's name (escaped), when the answer was taken, when it was last checked and the last error. A **Re-check** button calls the route of section 8.
  3. **Offered calls:** the calls of the stored answer as a table (service, methods, versions; 16 rows for MIRA 0.6.0), and a link to **`/admin/modules`** ("see which modules this makes available").
- The less common settings (page size, limits, cache lifetimes, quirks) stay in the generic form at `/admin/settings/brapi.client`, linked from the page.
- `/admin/modules` gets no change beyond a link back to `/admin/brapi`. That link is a card that `brapi.client` contributes to the new widget slot `admin-modules` of the shell's page (`ui.widget`), so the shell names no BrAPI module (CLAUDE.md, module rule 7). The card shows the server, how many calls it offers and when they were read.

### 13. Delivery: two pull requests

M2 is split, and both pull requests go into `dev` before `release/0.3.0`:

1. **`brapi.client` core.** Generated types, transport, the per-module views (the kernel's `consumerView`), paging, search, limiter, cache and prune job, settings and the token, `brapi-mock` with both fixture sets, unit and contract tests. `full` and `explore` gain `brapi.client`.
2. **`/serverinfo` and the operator.** The job and the source, the re-check and status routes, the `/admin/brapi` page, the E2E journey and the Gate 1 security notes (`docs/security/brapi-token.md`).

## Consequences

- Feature modules get typed, gated, cached and rate-limited reads with no BrAPI code of their own. A call they did not declare fails at once in tests.
- Every uncached request costs one Postgres statement for the budget. Cache hits cost none, and a read costs one indexed lookup.
- At MIRA's limit, a cold read of a large trial takes minutes. That is what the cache, and in M6 the phenotype index, are for.
- The `GET` fallback of search covers only single-valued filters. A feature that needs more on a server without `POST search` hides that feature.
- `http` and private addresses need a deployment setting. An operator cannot open them from the browser.

### Changes to copied Scorpion code

These are generic and can be offered back to Scorpion:

- **kernel:** the manifest field `consumerView` and its use in the dependency view (section 3).
- **integrations / core.notifications:** the webhook's pinned request moves to `packages/integrations` as `pinnedRequest()`. The webhook uses it unchanged.
- **kernel:** a capability source that answers `undefined` now fails closed again, even after an earlier answer, as ADR-0003 says; only a source that throws keeps the last snapshot (found while implementing).
- **core.ui-shell:** the page of modules draws the widget slot `admin-modules`.

## Testing (lean)

- **Unit:**
  - paging over a few pages, and the page cap;
  - the search decision (`POST` or `GET`, `200` or `202`);
  - cache key normalisation;
  - the limiter: concurrency held, `Retry-After` honoured across two clients sharing one budget row (acceptance criterion).
- **Contract:** the client against `brapi-mock` (`minimal`) and against the recorded `mira-0.6.0` set.
- **Integration (Postgres):**
  - the job stores `/serverinfo` and gating follows without a restart;
  - the last good answer is kept when the server fails;
  - a base-URL change fails closed;
  - re-check, including a denied case;
  - 422 for an invalid base URL;
  - the token never appears in a log line, an error, a response or a job row;
  - an undeclared call and a call that is not offered are refused, and so is a write.
- **E2E:** the operator enters the mock's address and a token, re-checks, sees the offered calls, and sees a module change state on `/admin/modules`. The E2E stack lists `127.0.0.1` in `BRAPI_PRIVATE_HOSTS`, and uses the `gating` stack's fixture module `test.gating`, which requires `GET studies`.

## Maintainer's answers (2026-12-21)

The draft left eight questions open. The maintainer accepted every proposal:

1. **Spec document:** the `brapi-V2.1` branch at `0a56264` (section 1).
2. **Calling module:** the kernel's `consumerView` (section 3).
3. **One ARC per deployment:** intended for v1. A deployment reads the one BrAPI root its base URL names; reading several ARCs would need its own ADR.
4. **Private addresses:** the deployment-level allow-list `BRAPI_PRIVATE_HOSTS` (section 9).
5. **Search `GET` fallback:** a filter with several values in one field and no `POST search` is refused (section 4).
6. **Limiter defaults:** 50 per minute, burst 5, 4 concurrent per process (section 6).
7. **Fixtures:** recorded from the MIRA instance and ARC the maintainer named in the developer's local, untracked `.env` (`MIRA_*`). The token never enters the repository, a log or the fixtures.
8. **Nightly `test:smoke`:** stays in the backlog until M3 has a user journey to run.

## Found while implementing (2026-12-21)

- **MIRA is on a private address.** From IPK's network, `mira.ipk-gatersleben.de` resolves to `192.168.0.10`. A deployment there must list it: `BRAPI_PRIVATE_HOSTS=mira.ipk-gatersleben.de` (section 9). The recorder needed the same.
- **MIRA 0.6.0 matches the specification** for the 16 calls the recording read. The contract tests pass against the recorded set with no quirk flag.
- **Observations are time series.** In the recorded ARC a plant has about 85 observations (74 time points, 4 variables), so a study's observations run into the thousands. That matters for the page size and for the sizing of M5's results view and M6's index (backlog).

## Found while implementing the second part (2026-12-22)

- **The kernel kept the last snapshot when the source answered `undefined`.** ADR-0003 says `undefined` means "not answered" and that keeping the last good answer is the source's job. The kernel now fails closed on `undefined` and keeps the last snapshot only when the source throws, so a new base URL closes the gate in every process within the capability cache's 5 s.
- **The re-check within the cooldown answers the stored status** instead of `429`. Saving the base URL queues the job, which may read `/serverinfo` just before the operator presses "Check again"; a refusal then would only confuse, and the stored answer is fresh anyway (section 8 updated).
- **Only one module may provide `kernel.capabilitySource`.** The M1 E2E stack `gating` keeps its static source and leaves `brapi.client` out; the new stack `brapi` runs the full profile, `test.gating` and a brapi-mock with the `mira-0.6.0` set.
