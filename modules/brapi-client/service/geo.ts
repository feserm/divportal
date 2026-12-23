// Where something is, from BrAPI's GeoJSON (WGS84): shared by the location map (DivPortal ADR-0005, section 7) and the
// germplasm's origin (ADR-0006, section 3). Moved here from brapi.core with M4.
import { z } from 'zod';

export interface Point {
  latitude: number;
  longitude: number;
}

const position = z.tuple([z.number(), z.number()]).rest(z.number());

/**
 * Where a location is, from its GeoJSON (WGS84): a `Point` as given; a `Polygon` or `MultiPolygon` by the mean of its
 * (first) outer ring, without the closing position. A feature is read through its geometry. A position outside
 * −180…180 / −90…90, or anything else, is no point (ADR-0005, section 7).
 */
export function pointOf(geo: unknown): Point | null {
  if (geo === null || typeof geo !== 'object') return null;
  const object = geo as { type?: unknown; geometry?: unknown; coordinates?: unknown };
  if (object.type === 'Feature') return pointOf(object.geometry);
  let ring: unknown;
  if (object.type === 'Point') ring = [object.coordinates];
  else if (object.type === 'Polygon') ring = (object.coordinates as unknown[] | undefined)?.[0];
  else if (object.type === 'MultiPolygon')
    ring = (object.coordinates as unknown[][] | undefined)?.[0]?.[0];
  const positions = z.array(position).min(1).safeParse(ring);
  if (!positions.success) return null;
  let points = positions.data;
  const [first, last] = [points[0]!, points[points.length - 1]!];
  if (points.length > 1 && first[0] === last[0] && first[1] === last[1])
    points = points.slice(0, -1);
  const longitude = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const latitude = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return null;
  return { latitude, longitude };
}

/** A point from decimal degrees given as text or numbers (MCPD's collecting site); out of range or not a number is none. */
export function pointOfDecimals(latitude: unknown, longitude: unknown): Point | null {
  const number = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\s*[-+]?\d+(\.\d+)?\s*$/.test(value)
        ? Number(value)
        : NaN;
  const lat = number(latitude);
  const lon = number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
  return { latitude: lat, longitude: lon };
}
