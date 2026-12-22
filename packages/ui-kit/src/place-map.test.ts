import { describe, expect, it } from 'vitest';
import { drawable, type MapPlace } from './place-map.ts';

describe('drawable', () => {
  const at = (longitude: number, latitude: number): MapPlace => ({
    name: 'p',
    longitude,
    latitude,
  });

  it.each<[string, MapPlace[], number[]]>([
    [
      'places in range, keeping their indexes',
      [at(11.28, 51.82), at(-180, -90), at(180, 90)],
      [0, 1, 2],
    ],
    ['a longitude past 180', [at(181, 0), at(0, 0)], [1]],
    ['a latitude past 90', [at(0, -90.5)], []],
    ['a value that is not a number', [at(Number.NaN, 0), at(0, Number.POSITIVE_INFINITY)], []],
  ])('draws %s', (_name, places, expected) => {
    expect(drawable(places).map(({ index }) => index)).toEqual(expected);
  });
});
