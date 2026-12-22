// The map of places (DivPortal ADR-0007): points on OpenStreetMap's standard tiles, drawn by Leaflet in
// `PlaceMap.svelte`. This file holds what can be tested without a browser: the tile source and which places can be
// drawn. Leaflet itself is loaded when the first map mounts, so a page without a map never downloads it.
//
// The tiles come from OpenStreetMap's own servers: every map view sends the visitor's IP address there, which the
// instance's privacy notice has to say (an operator's text, ADR-0007). The page's own policy is `no-referrer`, but
// OSM's tile policy refuses tiles without a Referer, so the tiles alone send the instance's origin: never the path,
// which names studies and germplasm.

/** OSM's standard tiles, as its tile usage policy asks to address them (no subdomains). */
export const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/** The origin the Content-Security-Policy's `img-src` allows for the tiles. */
export const OSM_TILE_ORIGIN = 'https://tile.openstreetmap.org';
/** The credit OSM's licence requires on every map. Fixed HTML of ours, never data. */
export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
/** What a tile request tells OSM about the page: the origin only. */
export const TILE_REFERRER_POLICY = 'strict-origin';
/** The closest a map zooms in to fit its places: one place shows its region, not a street. */
export const FIT_MAX_ZOOM = 8;

export interface MapPlace {
  /** What the place is called: a tooltip and the table's first column. Text from the BrAPI server: never HTML. */
  name: string;
  /** Degrees, WGS 84. */
  longitude: number;
  latitude: number;
}

/** The places a map can draw, each with its index in the list it was given (what `onselect` answers). */
export function drawable(places: readonly MapPlace[]): { place: MapPlace; index: number }[] {
  return places.flatMap((place, index) =>
    Number.isFinite(place.longitude) &&
    Number.isFinite(place.latitude) &&
    Math.abs(place.longitude) <= 180 &&
    Math.abs(place.latitude) <= 90
      ? [{ place, index }]
      : [],
  );
}
