# Gate 1 checklist

Gate 1 ([implementation.md](implementation.md)): an operator deploys DivPortal, enters the BrAPI URL and token, and sees which modules the server supports. The token never reaches the browser.

## 1. Deploy and connect

- [ ] Run the `0.3.0-full` image with `BRAPI_PRIVATE_HOSTS=mira.ipk-gatersleben.de`, because MIRA is on a private address.
- [ ] Sign in as Admin and open **Administration › BrAPI server**.
- [ ] Enter MIRA's base URL (`https://…/<repo>/brapi/v2`) and a **read-only** token, then save. The token field empties and the page shows "Stored".
- [ ] Press **Check again**. Expect server "MIRA" and 16 offered calls.
- [ ] Open **Administration › Modules**. The card shows "MIRA offers 16 calls".
  - No module in 0.3.0 needs BrAPI calls yet, so no module changes state. The E2E test (`apps/web/e2e/brapi-server.spec.ts`) proves that part against the mock.

## 2. Failure behaviour

- [ ] A wrong token shows an HTTP 401 error, and the last good list of calls stays.
- [ ] A different base URL shows no calls until it has been checked (fails closed).
- [ ] An `http://` URL, or a private host not listed in `BRAPI_PRIVATE_HOSTS`, is refused with 422 on save.

## 3. Security review

Details are in [security/brapi-token.md](security/brapi-token.md).

- [ ] **No token in the browser.** In the dev tools, neither the page source nor the network responses contain the token. `GET /api/internal/brapi/status` answers only `tokenSet: true`.
- [ ] **No token in logs.** The server and worker logs don't contain it (`grep` for the token).
- [ ] **No token in the database.** It is absent from every table except as ciphertext in the secrets store.
- [ ] **Access control.** A plain user gets 403 on `/admin/brapi` and on both BrAPI routes. Setting the token needs `core.settings.secret.write`.
- [ ] **Outbound requests.** The token is sent only to the configured origin: redirects aren't followed, and the connection goes to the address checked at connect time (no DNS rebinding). Metadata addresses are always refused.
- [ ] **Audit.** A re-check and a token change each appear in the audit log, by name only, never the value.

## 4. Decide before passing the gate

- [ ] Is the MIRA token really read-only? Only MIRA can enforce that.
- [ ] Should replacing a secret ask for a fresh sign-in? It's in the [backlog](backlog.md); decide whether it blocks Gate 1.
