# The world outline of the map

`world-land.json` is derived from Natural Earth's 1:110m land polygons (public domain; THIRD_PARTY_NOTICES.md):

- Source: [nvkelso/natural-earth-vector](https://github.com/nvkelso/natural-earth-vector), commit
  `ca96624a56bd078437bca8184e78163e5039ad19`, file `geojson/ne_110m_land.geojson` (SHA-256
  `9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9`, 138,160 bytes, 127 polygons).
- Changed: the properties are dropped and every coordinate is rounded to 2 decimals (about 1 km), written as compact
  JSON (86,750 bytes). Nothing else.

It is the base of the chart adapter's map (DivPortal ADR-0005, section 7), loaded only when a map is drawn. The browser
loads no map data from a third party.
