import { describe, expect, it } from 'vitest';
import {
  geoAlbersUsa,
  geoEqualEarth,
  geoIdentity,
  geoMercator,
  geoOrthographic,
  geoPath,
  geoTransform,
} from 'd3-geo';
import { randomLcg, randomUniform } from 'd3-random';

import { geoLine } from './geoLine.js';

const projections = {
  mercator: geoMercator(),
  // Broken in two where it crosses the antimeridian
  'rotated equal earth': geoEqualEarth().rotate([170, 0]),
  // Clipped to the near side
  orthographic: geoOrthographic().rotate([30, -20]),
  'clipped to an extent': geoMercator().clipExtent([
    [300, 150],
    [600, 300],
  ]),
  'without resampling': geoMercator().precision(0),
  // Several projections in one, dropping what falls outside of them
  composite: geoAlbersUsa(),
  identity: geoIdentity()
    .scale(2)
    .clipExtent([
      [-100, -50],
      [100, 50],
    ]),
  transform: geoTransform({
    point(x, y) {
      this.stream.point(x * 2, -y);
    },
  }),
};

describe('geoLine', () => {
  it.each(Object.entries(projections))('draws as `geoPath` does: %s', (_, projection) => {
    const random = randomLcg(42);
    const longitude = randomUniform.source(random)(-180, 180);
    const latitude = randomUniform.source(random)(-85, 85);

    for (let i = 0; i < 500; i++) {
      // From no points, and a lone one, up
      const coordinates = Array.from(
        { length: i % 8 },
        () => [longitude(), latitude()] as [number, number]
      );
      expect(geoLine(projection as any, coordinates)).toBe(
        geoPath(projection)({ type: 'LineString', coordinates }) ?? ''
      );
    }
  });
});
