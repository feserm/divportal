# The BrAPI token and the server-side proxy (Gate 1)

Notes for the Gate 1 security review of M2. They describe what is built; the decisions and their reasons are in [ADR-0004](../adr/0004-brapi-client.md) (sections 2, 8, 9 and 12).

## What the token is

DivPortal reads one BrAPI server per deployment with **one bearer token, shared by every user** (CLAUDE.md, BrAPI rule 6). The token should be a read-only one: DivPortal never writes to the BrAPI server in v1, and the client refuses every write except the `POST` of a search.

## Where it lives

- In the encrypted secrets store of `core.settings`, as the secret `brapi.client.token`: AES-256-GCM under the deployment's `SECRETS_KEY` (ADR 0016).
- In the memory of each server and worker process, for at most 5 s after it was read, and dropped at once when `settings.secret.changed@1` names it.

It is **never** in settings JSON, a log line, an error, an API response, job data, an event, the response cache, or the browser. Tests check this: the token appears in no log line, error, API response or database table (`modules/brapi-client/security.test.ts`, `apps/server/src/brapi-serverinfo-routes.test.ts`).

## Who can set it

- On the page **Administration › BrAPI server** (`/admin/brapi`), through `PUT /api/internal/secrets/brapi.client.token`. It needs the permission `core.settings.secret.write` (Admin), and the route is audited (the name of the secret, never its value). The token field is write-only: it is emptied the moment the value is sent, and the page only learns `tokenSet: true|false`.
- On the host, with `divportal set-secret brapi.client.token`: the value is typed without echo, or read from standard input when that is not a terminal.

Changing the token empties the response cache, because another token may see other data, and queues a new read of `/serverinfo`.

## How it never reaches the browser

- **Only `brapi.client` talks to the BrAPI server** (BrAPI rule 1). The browser talks to DivPortal's API only; the web app's Content-Security-Policy keeps `connect-src 'self'`.
- The client adds `Authorization: Bearer …` in its transport, on the server, and nowhere else.
- No route returns the token or a raw BrAPI answer that could echo it. The operator's status route answers the base URL, `tokenSet`, the server's name, the offered calls, timestamps and an error **kind** and HTTP status.
- An error never carries the token, the URL with its query, a header or any part of the response body.

## Where the token may be sent

- **Only to the configured origin.** Redirects are never followed, so the token cannot be passed to another origin or downgraded to `http`.
- **To a pinned address.** The host is resolved once, every address is classified, and the connection goes to the checked address, so a second DNS lookup cannot point it elsewhere (no DNS rebinding).
- **Within limits:** a 10 s connect timeout, a whole-request timeout (default 30 s), at most 32 MiB of response, and one request budget per token shared by every process (Postgres), which honours `429` and `Retry-After`.

## SSRF stance

The base URL makes the server send requests, with the token, to an address an Admin chooses.

- **`https` only, and private, loopback, link-local and unique-local addresses are refused**, unless the deployment lists the host in the environment variable `BRAPI_PRIVATE_HOSTS`. An operator in the browser cannot widen this list.
- **Metadata addresses** (`169.254.169.254` and the like) are refused even when listed.
- **`http`** is accepted only for a listed host that resolves to loopback (the mock server in development and E2E).
- **The check runs on save** (422) and **again on every connection**, because DNS can change after the save.
- **What remains:** an Admin can make the server send blind `GET` requests to a public `https` host, or to a listed internal one. No response body is ever returned to the caller. An Admin is trusted with the token anyway.

MIRA at IPK resolves to a private address, so a deployment there sets `BRAPI_PRIVATE_HOSTS=mira.ipk-gatersleben.de`: a deliberate act in the deployment's configuration.

## Open points for the review

- **Writes.** The MIRA token is limited to reading on MIRA's side: `GET` and the `POST` of `search/*` (maintainer, 2026-12-22, DivPortal ADR-0005). DivPortal's own refusal of writes (`write-refused`) stays as a second line, because it cannot enforce what a token of another server may do.
- **Rotation.** The token has no expiry check in DivPortal. A rejected token shows as `http 401` on the page and in the status route.
- **No recent authentication for secrets.** `PUT /secrets/{name}` needs `core.settings.secret.write` but not a fresh sign-in (as in Scorpion). Asking for one before the token is replaced would be a small change in `core.settings`; it is in the backlog.
