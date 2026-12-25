# brapi.client

The only code in DivPortal that talks to the BrAPI server (CLAUDE.md, BrAPI rule 1). Feature modules read BrAPI through it: typed, in pages, through search with a fallback, from a shared cache and within one request budget that every DivPortal process shares. Design and decisions: [DivPortal ADR-0004](../../docs/adr/0004-brapi-client.md).

Status: M2 complete: the client, the generated types, settings and the token, `brapi-mock`, the `/serverinfo` job and capability source, the re-check route and the operator page `/admin/brapi`.

## Manifest

| Part           | Value                                                                                                                                                                                                                                                                                                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id             | `brapi.client`                                                                                                                                                                                                                                                                                                                                                                   |
| table prefix   | `brapi_client_` (the default): `budget`, `cache`, `serverinfo`                                                                                                                                                                                                                                                                                                                   |
| dependencies   | `core.settings` (settings, the token secret, `settings.check`), `core.authz` (permission checks); `core.ui-shell` optional (the page)                                                                                                                                                                                                                                            |
| BrAPI calls    | none declared: it serves the calls of the modules that use it. Its own `GET serverinfo` is the bootstrap call (ADR-0004, section 3)                                                                                                                                                                                                                                              |
| permissions    | `brapi.client.status.read` (see the server and its calls), `brapi.client.check` (ask the server now); Admin holds both                                                                                                                                                                                                                                                           |
| routes         | `GET /brapi/status` (`brapi.client.status.read`); `POST /brapi/serverinfo/check` (`brapi.client.check`, strict rate limit, audited; within 10 s of the last read it answers the stored status)                                                                                                                                                                                   |
| jobs           | `brapi.client.serverinfo`, every 15 minutes UTC and after a change of the base URL or the token: reads `/serverinfo`, keeps the last good answer on failure. `brapi.client.cache-prune`, hourly at :45 UTC: removes expired answers and those of another base URL, then the oldest above `cacheMaxMegabytes`                                                                     |
| events         | handles `settings.secret.changed@1` for `brapi.client.token` (forgets the token in the process, empties the cache, queues the read) and `settings.changed@1` with `baseUrl` (deletes the `/serverinfo` of other addresses, so gating fails closed, and queues the read)                                                                                                          |
| registries     | contributes `kernel.capabilitySource` (the stored `/serverinfo` of the current base URL; `undefined`, so closed, while there is none or the module is off), `settings.check` (the base URL's addresses must be allowed by the deployment), `ui.routes` and `ui.nav` (`/admin/brapi`), `ui.widget` (`brapi.client.status` in slot `admin-modules` of the shell's page of modules) |
| env            | `BRAPI_PRIVATE_HOSTS` ([below](#private-addresses))                                                                                                                                                                                                                                                                                                                              |
| public service | `ctx.deps['brapi.client']`: a view made for the calling module by the kernel (`consumerView`)                                                                                                                                                                                                                                                                                    |

## Using it from a module

Declare every call in the manifest, as `/serverinfo` spells it, and depend on `@divportal/brapi-client` in `package.json`:

```ts
brapi: {
  requires: [{ service: 'studies', method: 'GET' }],
  optional: [{ service: 'search/germplasm', method: 'POST' }, { service: 'germplasm', method: 'GET' }],
},
```

```ts
import type { BrapiSchemas } from '@divportal/brapi-client/public';

const brapi = ctx.deps['brapi.client'];
for await (const study of brapi.list<BrapiSchemas['Study']>({ service: 'studies', method: 'GET' }, { query: { trialDbId } })) { … }
const { result } = await brapi.get({ service: 'studies/{studyDbId}', method: 'GET' }, { path: { studyDbId } });
for await (const g of brapi.search<BrapiSchemas['Germplasm']>('germplasm', { germplasmPUIs: [pui] })) { … }
if (await brapi.may({ service: 'seasons', method: 'GET' })) { … } // an optional call: hide the widget when not offered
```

Before any traffic, the view refuses (as a `BrapiError` with `kind`):

1. `write-refused`: anything but `GET` and the `POST` of `search/*`, even when declared and offered (v1 is read-only);
2. `not-declared`: a call the module did not declare;
3. `not-offered`: a call the server does not offer, and every call before `/serverinfo` was read.

Other kinds: `http` (with `status`), `timeout`, `network`, `redirect` (never followed), `too-large` (over 32 MiB, or more pages than `maxPages`), `invalid-response` (not a BrAPI envelope), `busy` (the budget or a `Retry-After` would make the caller wait longer than `maxWaitSeconds`), `not-configured`, `address-refused`, `query-not-supported`. An error never carries the token, the URL with its query, a header or the body.

- **Paging** (`pages`, `list`) asks for the entity's page size (`pageSizes`, else `pageSize`; a caller may lower it), follows `metadata.pagination` and stops after the last page, or after a short page when the server gives no `totalPages`. A server that answers smaller pages than asked for (its `pagination.pageSize`) is followed: the next pages are asked in its size, so none is skipped. Reaching `maxPages` (a caller may lower it, never raise it) is `too-large`, never a silent cut. Token paging is not supported.
- **Search** uses `POST search/{entity}` when the module declared it and the server offers it, else a filtered `GET {entity}`, mapping each body field to its `GET` parameter (generated from the specification). A field with several values, or without a `GET` form, is `query-not-supported` when there is no `POST`. A `202` is polled through `GET search/{entity}/{searchResultsDbId}`, which the `POST` implies (0.5, 1, 2, 4 s, then every 5 s, at most 60 s).
- **One page of a search** (`searchPage(entity, filter, { page, pageSize })`): the same choice of `POST` or `GET`, but only the asked page, with the server's `metadata.pagination`, for searches the server pages (brapi.germplasm, ADR-0006).

Helpers for feature modules, in `public.ts` (ADR-0006, "Found while implementing"):

- `readOne(client, entity, dbId)`: the single-item call when offered, else the list filtered by the DbId; `null` when the server has no such object.
- `asProblem(fn)` and `problemOf(error)`: a `BrapiError` as the route's problem (`503 brapi-busy` with `Retry-After`, `502 brapi-unavailable`, `404` for a call that is not offered), never a 500.
- `linkOf(value)`: the link a server value may become, only an `http(s)` address or a DOI (`doi:10.…`, `10.…`, as `https://doi.org/…`); `null` for anything else (moved here from brapi.germplasm for ADR-0009).
- `pointOf(geometry)` and `pointOfDecimals(latitude, longitude)`: a map point from a GeoJSON `Point` or `Feature` (a `Polygon`'s outer ring averaged), or from MCPD's decimal degrees; `null` for anything out of range.

## Settings

| Key                            | Default                                            | Meaning                                                                                                          |
| ------------------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `baseUrl`                      | none                                               | The server's root, ending in `/brapi/v2` (`https://mira.example.org/<arc>/brapi/v2`). Without it nothing is read |
| `pageSize`                     | 1000                                               | Records per request (1 to 10,000)                                                                                |
| `pageSizes`                    | `{ observations: 10000, observationunits: 10000 }` | Records per request for one entity, in place of `pageSize` (ADR-0009, section 2)                                 |
| `maxPages`                     | 1000                                               | The most pages one read may take                                                                                 |
| `concurrency`                  | 4                                                  | Requests open at once, per DivPortal process                                                                     |
| `rate.perMinute`, `rate.burst` | 50, 5                                              | The request budget shared by every process (MIRA allows 60 per minute per token)                                 |
| `timeoutSeconds`               | 30                                                 | The longest one request may take                                                                                 |
| `maxWaitSeconds`               | 20                                                 | How long a request waits for the budget or a `Retry-After` before it is `busy`                                   |
| `cacheTtlSeconds`              | `{ default: 3600 }`                                | Lifetime of a cached answer per entity (`studies`, `observations`, …); `0` turns caching off for it              |
| `cacheMaxMegabytes`            | 512                                                | The cache's size bound                                                                                           |
| `quirks.*`                     | all `false`                                        | [Quirk flags](#quirk-flags)                                                                                      |

The base URL is checked on save (422 at the field): an absolute `https` address with no user info, query or fragment, ending in `/brapi/v2`, whose host resolves only to allowed addresses.

### The token

The token is the secret **`brapi.client.token`** in the encrypted secrets store of `core.settings`. Set it on the secrets page or with `divportal set-secret brapi.client.token`; it is never shown again. It is optional: without one, requests go without an `Authorization` header, for a public server such as the BrAPI test server ([ADR-0005](../../docs/adr/0005-brapi-core.md), section 11); a server that needs one then answers `401`. Only the transport reads it (kept in the process for 5 s, dropped at once when the secret changes), and it goes only into the `Authorization` header of requests to the base URL. A change empties the cache, because a new token may see other data.

### Private addresses

The server makes requests, with the token, to the address an Admin enters. Public addresses are allowed. Loopback, private, link-local and unique-local addresses are refused unless the deployment lists the host in **`BRAPI_PRIVATE_HOSTS`**: host names, IP addresses or CIDR ranges, comma-separated (`BRAPI_PRIVATE_HOSTS=mira.ipk-gatersleben.de`). Metadata addresses are refused even when listed. Plain `http` is allowed only for a listed host that resolves to loopback (`brapi-mock`). The address is checked on save and again on every connection, and the connection goes to the address that was checked (no DNS rebinding).

## Limits, cache and retries

- **Budget, across processes.** A token bucket per base URL in `brapi_client_budget`, taken with one statement. A `429`, or a `503` with `Retry-After` (seconds or an HTTP date, capped at 300), sets `paused_until`, and every process waits.
- **Concurrency, per process.** At most `concurrency` requests open.
- **Retries.** A `429` or `503` with `Retry-After` is retried after the wait, at most 3 times. Nothing else is retried.
- **Cache.** `brapi_client_cache`: `200` answers with a sound envelope and no `ERROR` status, gzip-compressed, keyed by a SHA-256 of the base URL, method, path, sorted query and the canonical search body. Never cached: errors, `202` answers, polls, `/serverinfo`, entries over 8 MiB.
- **Single flight.** Identical requests in one process share one upstream request.

## Quirk flags

Deviations of one server from BrAPI 2.1 are handled here, behind a flag that is off by default, and nowhere else (BrAPI rule 3). Each is declared in `service/quirks.ts`, appears as `quirks.<name>` in the settings, is listed below with the server and version it was seen on, and has a test that fails without it.

| Flag                 | Server                                     | Deviation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `observationsByUnit` | BrAPI Community Test Server, December 2026 | Answers no observations to a filter by study (`studyDbIds`, `GET ?studyDbId=`), though its observations name their study. With the flag on, a search of observations by study reads the study's units first and then their observations by `observationUnitDbIds`: `UNITS_PER_SEARCH` (1,000) units per `POST`, one unit per `GET`. A module that uses it must declare a units call. The first page then counts only the first batch, so a reader's bound on observations sees part of the total. Meant for small servers. |

MIRA 0.6.0 needs no flag for the 16 calls it offers.

## Generated types

`pnpm brapi:types` generates `generated/brapi.ts` (every path and schema, `openapi-typescript`) and `generated/spec-index.ts` (entity names, and the `GET` parameters of each search field) from the vendored specification in `spec/` (see [spec/SOURCE.md](spec/SOURCE.md)). It never downloads. `pnpm generated:check` fails when the specification's hash does not match `SOURCE.md` or a generated file is out of date. At run time only the envelope is checked.

## Recording fixtures

`scripts/record-fixtures.ts` records a fixture set for `brapi-mock` from a real server, through this module's own transport and paging. It is never run in CI. The token comes from standard input:

```bash
grep '^MIRA_TOKEN=' .env | cut -d= -f2- | \
  BRAPI_PRIVATE_HOSTS=mira.ipk-gatersleben.de pnpm --filter @divportal/brapi-client record --url "$MIRA_URL"
```

It reads `/serverinfo`, every program, trial, location, study type and variable, three studies (or those named by `--study <id>`, repeatable) with eight observation units each and exactly their observations, the germplasm they name and the MCPD of five, anonymises (person names, e-mails and ORCIDs replaced; URLs of the server and PLANTdataHUB replaced; the ARC path replaced; `additionalInfo` dropped), and writes `packages/brapi-mock/fixtures/<set>/`. Review the set before committing it.

## Tests

- `service/client.test.ts`: paging and the page cap, page sizes per entity and a server's smaller pages; the search decision (`POST` or `GET`, `200` or `202`); the quirk `observationsByUnit` off and on.
- `service/cache.test.ts`: cache key normalisation.
- `service/limiter.test.ts`: the concurrency of a process, and `Retry-After` honoured by a second process (acceptance criterion).
- `contract.test.ts`: every call of every fixture set (`minimal`, `mira-0.6.0`) read back through the client.
- `security.test.ts`: undeclared, not offered and write calls refused without traffic; 422 for a bad or disallowed base URL; the token in no log, error or stored row; a token change empties the cache; a public server read without a token; a `3xx` refused as `redirect` and not followed.
- `ui/ui.test.ts`: the two halves of the page agree, each behind a declared permission.
- `apps/server/src/brapi-serverinfo-routes.test.ts`: `/serverinfo` feeds gating without a restart, the last good answer stays when the server fails, a new base URL fails closed; the re-check refused without its permission and asked once within the cooldown; the token in no response, log line or table.
- `apps/web/e2e/brapi-server.spec.ts` (stack `brapi`, brapi-mock with `mira-0.6.0`): the operator enters the address and the token, checks, sees MIRA's 16 calls, and `test.gating` turns on.

## The operator page

`/admin/brapi` (menu: Administration › BrAPI server, permission `brapi.client.status.read`) holds the base URL and the token, the last check with its error if any, the button "Check again" and the table of offered calls. The base URL is saved through `PUT /settings/brapi.client`, the token through `PUT /secrets/brapi.client.token`; the page only knows whether a token is stored. Page size, limits and cache lifetimes stay on the generic settings page `/admin/settings/brapi.client`. The shell's page of modules shows a card from this module with a link back. Gate 1 notes: [docs/security/brapi-token.md](../../docs/security/brapi-token.md).
