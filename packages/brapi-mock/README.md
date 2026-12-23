# @divportal/brapi-mock

A small BrAPI 2.1 server for tests, E2E and development ([DivPortal ADR-0004](../../docs/adr/0004-brapi-client.md), section 11). It answers the calls its fixture set's `/serverinfo` lists, from plain JSON fixtures, and checks a bearer token (401 without it), unless it is started with `token: undefined`, as a public server. Like the client, it is generic: no endpoint knows a particular server.

```ts
import { startBrapiMock } from '@divportal/brapi-mock';

const mock = await startBrapiMock({ fixtures: 'minimal', token: 'test-token' });
mock.url; // http://127.0.0.1:<port>/brapi/v2
mock.switches.calls['GET studies'] = false; // 404, and gone from /serverinfo
mock.switches.searchAsync = true; // search answers 202; the first poll 202 again, then 200
mock.switches.refuse = { status: 429, retryAfterSeconds: 2, count: 1 }; // the next request is refused
mock.switches.refuse = { status: 302, location: 'https://elsewhere.example', count: 1 }; // a redirect
mock.switches.delayMs = 100; // every answer waits
mock.requests; // what it was asked: method, path, query, body, whether a bearer came (never the token)
mock.inFlight.max; // the most requests it answered at once
mock.reset();
await mock.close();
```

For E2E and development, run it as a process: `pnpm --filter @divportal/brapi-mock start --fixtures minimal --port 4010 --control`. It accepts the token in `BRAPI_MOCK_TOKEN` (default `mock-token`, a test value). With `--control`, and only on a loopback host, it also serves `GET`/`PUT /__mock/switches`, `GET /__mock/requests` and `POST /__mock/reset`.

## Fixture sets

| Set          | Source                                                                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| `minimal`    | Hand-made and fictional: 21 calls, 29 germplasm, 4 studies, 4 locations, 36 units, 60 observations        |
| `mira-0.6.0` | Recorded from one ARC of MIRA 0.6.0 and anonymised: its 16 calls, 3 studies, 24 units, 2,037 observations |

A set is a folder of JSON files: `serverinfo.json` (the `result` of `/serverinfo`), `<entity>.json` (the objects of a list call), and `details/<a>__<b>.json` for calls below an object (`germplasm__mcpd.json`: MCPD by `germplasmDbId`). Single objects (`studies/{studyDbId}`) are found in the entity's list by the path parameter's name. List filters compare a query parameter, or a search body field (plural or not), with the field of the same name.

`minimal` also has what the BrAPI 2.1 specification allows and MIRA 0.6.0 lacks, so brapi.core runs every branch against a mock (DivPortal ADR-0005, section 10): the single-item calls of studies, trials, programs and locations, `seasons` and `search/studies`; a study whose units are on two levels (`plot`, `plant`) and one without a level; a location without coordinates (whose DbId has a space and a colon) and one given as a `Polygon`; a `documentationURL` that is not an `http` address, and a contact whose e-mail is not an address.

For brapi.germplasm (DivPortal ADR-0006, section 10) it also has: `germ-001` with synonyms, a donor, a taxon id, three origins (a `Point` feature, a `Polygon`, none) and a full MCPD passport whose remarks hold `<script>` and Markdown; `germ-002` with a `javascript:` documentation address and donor PUI and a collecting site out of range; germplasm without a PUI (`germ-026`, whose species is written as the binomial), with a PUI that needs encoding (`germ-027`), and two that share one PUI (`germ-028`, `germ-029`).

Recorded sets come from `modules/brapi-client/scripts/record-fixtures.ts` (see the brapi.client README), never from hand edits, and are kept as written (excluded from Prettier). `brapi.client`'s contract tests run against every set in `fixtures/`.
