# @divportal/integrations

Adapters for external services that the core modules use. Copied from Scorpion (DivPortal ADR-0002), trimmed to what
DivPortal's core needs; Scorpion's SPDX, DOI, OpenAlex, OSIRIS and SRP adapters were left out.

## `pwned-passwords`

The Have I Been Pwned range API, for the password check of `core.identity` (ASVS 6.2.4, 6.2.12).

- `createPwnedPasswords(options)` sends only the first 5 hex characters of the password's SHA-1 (`GET /range/<prefix>`, `Add-Padding: true`); the password and the rest of the hash never leave the process. It times out after 2 seconds and keeps up to 1000 ranges in memory for 24 hours. No dependency: it uses Node's `fetch`.
- `check(password)` answers `breached`, `clean` or `unavailable`. `unavailable` (timeout, network, status) is counted in `pwnedPasswordFailures()`, which the server exposes as a Prometheus counter. The adapter does not decide what to do about it: `core.identity` accepts the password and logs a warning ([Scorpion ADR-0026](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0026-credential-rules-throttling-and-mail-confirmed-linking.md)).
- `createStubPwnedPasswords({ breached, unavailable })` never touches the network, for tests and for `NODE_ENV=test`.

## `address-range`

`classifyAddress(ip)` says whether an IP address is public, private, loopback, link-local or otherwise reserved. The webhook transport of `core.notifications` and `brapi.client` use it to refuse targets inside the network (SSRF).

## `pinned-request`

`pinnedRequest(target, options)` makes one HTTP(S) request to an address that was checked before (`{ url, address }`): the connection goes to that address through a custom `lookup`, so no second lookup (DNS rebinding) happens, while SNI and `Host` keep the name. Redirects are never followed (a `3xx` comes back as a status), one connection is used per request, the whole request has a timeout, and the body is read up to `maxResponseBytes` (`truncate` or `fail`). Failures are a `PinnedRequestError` with a code (`timeout`, `aborted`, `too-large`, `network`), never the URL, a header or the body. It moved here from the webhook of `core.notifications` in DivPortal M2, so that the webhook and `brapi.client` share one implementation (DivPortal ADR-0004, section 2).
