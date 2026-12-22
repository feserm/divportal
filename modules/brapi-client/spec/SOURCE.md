# The vendored BrAPI 2.1 specification

`brapi-2.1.openapi.json` is the single OpenAPI 3.1 document of BrAPI 2.1, copied unchanged (DivPortal ADR-0004, section 1).

|            |                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| Repository | <https://github.com/plantbreeding/BrAPI>                                                             |
| Branch     | `brapi-V2.1`                                                                                         |
| Commit     | `0a562640f44bce7217b982ec22980b8a47561dda` (2026-07-16, "allow null values for non-required fields") |
| File       | `Specification/Generated/brapi_openapi.json`                                                         |
| Licence    | MIT, Copyright (c) 2021 BrAPI (see `THIRD_PARTY_NOTICES.md`)                                         |

The tag `V2.1` (2022) holds only the YAML parts; this compiled document comes from the branch that carries the 2.1 fixes since.

SHA-256: 52ae330a3a2694843eec7ed2e71546b4c9a78c15d741b579d3b329ac525381d8

To update: replace the file, update the commit and the SHA-256 above in the same reviewed commit, and run `pnpm brapi:types`. `pnpm generated:check` fails while the hash or the generated files do not match.
