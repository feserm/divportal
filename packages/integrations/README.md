# @divportal/integrations

Adapters for external services that the core modules use. Copied from Scorpion (DivPortal ADR-0002), trimmed to what
DivPortal's core needs; Scorpion's SPDX, DOI, OpenAlex, OSIRIS and SRP adapters were left out.

## `pwned-passwords`

The Have I Been Pwned range API, for the password check of `core.identity` (ASVS 6.2.4, 6.2.12).

- `createPwnedPasswords(options)` sends only the first 5 hex characters of the password's SHA-1 (`GET /range/<prefix>`, `Add-Padding: true`); the password and the rest of the hash never leave the process. It times out after 2 seconds and keeps up to 1000 ranges in memory for 24 hours. No dependency: it uses Node's `fetch`.
- `check(password)` answers `breached`, `clean` or `unavailable`. `unavailable` (timeout, network, status) is counted in `pwnedPasswordFailures()`, which the server exposes as a Prometheus counter. The adapter does not decide what to do about it: `core.identity` accepts the password and logs a warning ([Scorpion ADR-0026](https://github.com/scorpion-monitoring/scorpion/blob/d6ad9e377120f57f70c095a88545b19df53e2320/docs/adr/0026-credential-rules-throttling-and-mail-confirmed-linking.md)).
- `createStubPwnedPasswords({ breached, unavailable })` never touches the network, for tests and for `NODE_ENV=test`.

## `address-range`

`classifyAddress(ip)` says whether an IP address is public, private, loopback, link-local or otherwise reserved. The webhook transport of `core.notifications` uses it to refuse targets inside the network (SSRF).
