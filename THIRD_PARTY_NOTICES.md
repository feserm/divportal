# Third-party notices

DivPortal is licensed under the ISC License (see [LICENSE](LICENSE)). The following work is included in the source
of the application and keeps its own licence.

## Scorpion

The workspace and toolchain, `packages/*`, `apps/server`, `apps/web` and the `core-*` modules were copied from
[Scorpion](https://github.com/scorpion-monitoring/scorpion) at commit `d6ad9e377120f57f70c095a88545b19df53e2320`
and changed as [DivPortal ADR-0002](docs/adr/0002-copy-kernel-and-core-modules.md) records.

```text
ISC License

Copyright (c) 2026 feserm

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE
OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

## Tabler Icons

The path data in [packages/contracts/src/icons.ts](packages/contracts/src/icons.ts) (the icons of the user interface)
is copied from the outline icons of [Tabler Icons](https://tabler.io/icons) by `pnpm icons:generate`. The package
`@tabler/icons` is a development dependency only; nothing of it is installed in an image.

```text
MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## BrAPI

The BrAPI 2.1 specification in [modules/brapi-client/spec/brapi-2.1.openapi.json](modules/brapi-client/spec/brapi-2.1.openapi.json) is
copied unchanged from [plantbreeding/BrAPI](https://github.com/plantbreeding/BrAPI) (see `SOURCE.md` beside it). The
types in `modules/brapi-client/generated/` are generated from it by `pnpm brapi:types`.

```text
MIT License

Copyright (c) 2021 BrAPI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Natural Earth

The world outline of the locations map, [packages/ui-kit/src/geo/world-land.json](packages/ui-kit/src/geo/world-land.json), is
derived from Natural Earth's 1:110m land polygons (see `SOURCE.md` beside it). Natural Earth is in the public domain:
"All versions of Natural Earth raster + vector map data found on this website are in the public domain." Made with
Natural Earth.
