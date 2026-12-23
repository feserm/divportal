# ADR-0007: Maps on OpenStreetMap with Leaflet

- Status: accepted (2026-12-22)
- Date: 2026-12-22
- Milestone: M4
- Supersedes: [ADR-0005](0005-brapi-core.md), section 7, "The base map" (and the maintainer's answer 3 there)

## Context

M3 drew the locations map with ECharts on a bundled Natural Earth world outline, so that the browser loads nothing from a third party (ADR-0005, section 7). M4 added two more maps with the same outline: a germplasm's origin and its MCPD collecting site (ADR-0006, section 3). Both ADRs set map tiles aside: tiles show roads, towns and terrain, but they send each visitor's IP address to the tile server and need the Content-Security-Policy to allow it.

While reviewing M4, the maintainer asked for real OpenStreetMap maps drawn with Leaflet in place of the outline, for every map.

## Decision

### 1. Leaflet, behind one ui-kit component

- **`PlaceMap.svelte` in ui-kit** draws places (a name, a longitude and a latitude) on OSM's tiles with Leaflet 1.9.4, the current stable release (2.0 is in beta). A page passes its places, a label and, if a place can be chosen, an `onselect` callback with the place's index. No module imports Leaflet itself.
- **New runtime dependency:** `leaflet` (BSD-2-Clause), in ui-kit only. Its script (about 42 kB gzipped) is loaded when the first map mounts, so a page without a map never downloads it. Its stylesheet (about 4 kB gzipped) is a static import and ships with ui-kit's styles, because a stylesheet fetched later by script would be injected in a way the CSP's `style-src` is not written for. `@types/leaflet` is a dev dependency.
- **Places are circles** (`circleMarker`, SVG), not Leaflet's image markers: no marker images, and the colour follows the theme's first series colour. A circle's tooltip is the place's name as a text node. Names come from the BrAPI server and Leaflet reads a tooltip string as HTML, so a string is never passed.
- **Framing:** the map fits all its places with a margin, zoomed in no closer than level 8, so one place shows its region rather than a street.
- **The wheel scrolls the page**, not the map. The zoom buttons, a double click, a pinch and the keyboard (plus and minus, once the map has focus) zoom it, and the arrow keys pan it.
- **The chart adapter loses its `map` type.** `mapBounds`, ECharts' `GeoComponent` and `ScatterChart`, and the vendored Natural Earth outline are removed. Charts stay ECharts, behind the adapter.

### 2. The tiles: OpenStreetMap's own, fixed

- **Source:** `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, as OSM's tile usage policy asks to address it (no subdomains). There is no setting: the maintainer chose fixed OSM tiles over an operator setting. A setting for an operator's own tile server stays in the backlog.
- **Attribution:** "© OpenStreetMap contributors", linked to OSM's copyright page, on every map, as the ODbL and the tile policy require. Leaflet's own prefix (its name and a flag) is switched off; Leaflet's licence does not ask for it.
- **CSP:** `img-src` gains exactly `https://tile.openstreetmap.org`, in the web app (`apps/web/vite.config.ts`) and in the component harness. Nothing else changes. Leaflet sets positions through the CSS object model and draws circles with SVG attributes, so `style-src-attr` stays as strict as it is. The component specs run under the application's policy and find no violation.
- **Referer:** the app sends `Referrer-Policy: no-referrer`, but OSM refuses browser tile requests without a Referer. The tile images alone set `referrerpolicy="strict-origin"` (Leaflet's `referrerPolicy` option), so OSM learns the instance's origin and never the page's path, which names studies and germplasm. Every other request keeps `no-referrer`. A component test checks the Referer a tile request carries.
- **Privacy:** every map view sends the visitor's IP address, and the area shown, to the OpenStreetMap Foundation's servers. Each map says so in one line under it ("The map tiles come from OpenStreetMap: …"). The instance's privacy notice is an operator's text (CLAUDE.md, "No hard-coded branding"), so DivPortal cannot write it. The operator documentation and the release notes tell operators to name OSM there.
- **Usage policy:** OSM's servers are run by volunteers for moderate use. DivPortal's maps are small, viewed one at a time, and Leaflet caches tiles in the browser. An instance with heavy use should move to its own tile server (the backlog item above).

### 3. Accessibility

- The map region is labelled and described ("The arrow keys move the map, plus and minus zoom"). The same places are always in a table behind "Show the places as a table", as the chart's table is.
- A place that can be chosen (a location's studies) is a button in that table, so a keyboard user chooses a place without pointing at a circle.
- The component specs check the keyboard path and run axe in both themes.

### 4. Tests

- **No test loads real tiles.** Every E2E page and the component harness answer tile requests with a blank tile (`apps/web/e2e/support/tiles.ts`). The requests are still seen, which the Referer test uses.
- **Unit:** which places can be drawn (`drawable`: in range, finite), table-driven.
- **Component** (`apps/web/e2e/components/place-map.spec.ts`): the Referer is the origin only; out-of-range places are not drawn; a hostile name stays text in the tooltip and runs nothing; the keyboard path through the table; axe in both themes; no CSP violation.
- **E2E:** the locations map of the `brapi` stack draws its circles. The security-headers spec pins `img-src` to `'self' data: https://tile.openstreetmap.org`.

## Consequences

- Maps show roads, towns and terrain, and zoom down to street level.
- Each map view is a request to a third party with the visitor's IP address. Operators must name OpenStreetMap in their privacy notice, and an instance cannot avoid it without the backlog's tile setting.
- The CSP allows one more image origin.
- One more runtime dependency, in ui-kit: its script is loaded only with a map.
- ui-kit no longer ships the Natural Earth outline (about 87 kB), and the chart adapter is charts only again.

### Changes to copied Scorpion code

- **ui-kit:** the new `PlaceMap.svelte` and `place-map.ts`, and the `map` type removed from the chart adapter again. Scorpion never had the map type (ADR-0005 added it), so this returns the adapter to Scorpion's shape. `PlaceMap` is generic and could be offered back.
- **apps/web:** `img-src` in the CSP, and the tile stub in the E2E fixtures.
