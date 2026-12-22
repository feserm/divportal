// Points from BrAPI's GeoJSON and from MCPD's decimal degrees, with known answers.
import { describe, expect, it } from 'vitest';
import { pointOf, pointOfDecimals } from './geo.ts';

describe('pointOf', () => {
  it.each([
    [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [11.27, 51.83, 112] } },
      { longitude: 11.27, latitude: 51.83 },
    ],
    // The mean of the outer ring, without its closing position.
    [
      {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
            [0, 0],
          ],
        ],
      },
      { longitude: 1, latitude: 1 },
    ],
    [{ type: 'Point', coordinates: [200, 10] }, null],
    [{ type: 'Point', coordinates: ['11', '51'] }, null],
    [null, null],
  ])('%j → %j', (geo, point) => {
    expect(pointOf(geo)).toEqual(point);
  });
});

describe('pointOfDecimals', () => {
  it.each([
    ['41.9967', '93.7431', { latitude: 41.9967, longitude: 93.7431 }],
    [52.1, -1.5, { latitude: 52.1, longitude: -1.5 }],
    ['95', '10', null],
    ['N 41', '93', null],
    [null, '93', null],
  ])('%j, %j → %j', (latitude, longitude, point) => {
    expect(pointOfDecimals(latitude, longitude)).toEqual(point);
  });
});
