import { describe, expect, it } from 'vitest';
import { geoAlbers, geoMercator, geoPath, type GeoProjection } from 'd3-geo';

import { GeoState, type GeoStateProps } from './geo.svelte.js';

const size = { width: 400, height: 300 };

/** The projection of a 400 × 300 map with the given props */
function projectionOf(props: GeoStateProps) {
  let projection!: GeoProjection;
  $effect.root(() => {
    projection = new GeoState(
      () => props,
      () => size
    ).projection!;
  })();
  return projection;
}
const points = (coordinates: [number, number][]) => ({ type: 'MultiPoint' as const, coordinates });

describe('`geo.domain`', () => {
  it('fits what is between two corners', () => {
    const projection = projectionOf({
      projection: geoMercator,
      domain: [
        [-125, 24],
        [-67, 49],
      ],
    });
    const [left, bottom] = projection([-125, 24])!;
    const [right, top] = projection([-67, 49])!;
    expect([left, right]).toEqual([expect.closeTo(0), expect.closeTo(400)]);
    // Centered in the room it leaves
    expect(top).toBeGreaterThan(0);
    expect(top + bottom).toBeCloseTo(300);
  });

  it('fits all of its sides where a projection curves them', () => {
    // Wider to the south, its parallels bowed
    const projection = projectionOf({
      projection: geoAlbers,
      domain: [
        [-125, 24],
        [-67, 49],
      ],
    });
    const sides = Array.from({ length: 59 }, (_, i) => -125 + i).flatMap((longitude) =>
      [24, 49].map((latitude) => projection([longitude, latitude])!)
    );
    for (const [x, y] of sides) {
      expect(x).toBeGreaterThan(-0.5);
      expect(x).toBeLessThan(400.5);
      expect(y).toBeGreaterThan(-0.5);
      expect(y).toBeLessThan(300.5);
    }
    // Where fitting to the corners alone would leave it out
    const corners = geoAlbers().fitSize(
      [400, 300],
      points([
        [-125, 24],
        [-67, 49],
      ])
    );
    expect(corners([-67, 24])![0]).toBeGreaterThan(400.5);
  });

  it('crosses the antimeridian with `east` less than `west`', () => {
    const projection = projectionOf({
      projection: () => geoMercator().rotate([130, 0]),
      domain: [
        [160, -5],
        [-55, 64],
      ],
    });
    expect(projection([160, 0])![0]).toBeCloseTo(0);
    expect(projection([-55, 0])![0]).toBeCloseTo(400);
    // Alaska's in it
    expect(projection([-150, 60])![0]).toBeGreaterThan(0);
    expect(projection([-150, 60])![0]).toBeLessThan(400);
  });

  it('fits around a point', () => {
    const projection = projectionOf({
      projection: geoMercator,
      domain: { center: [-122.4, 37.8], radius: 0.1 },
    });
    const [x, y] = projection([-122.4, 37.8])!;
    expect(x).toBeCloseTo(200, 0);
    expect(y).toBeCloseTo(150, 0);
    expect(projection([-122.4, 37.9])![1]).toBeCloseTo(0, 0);
  });

  it('fits GeoJSON as `fitGeojson` does, and is used over it', () => {
    const geojson = points([
      [0, 0],
      [20, 10],
    ]);
    const bounds = (props: Partial<GeoStateProps>) =>
      geoPath(projectionOf({ projection: geoMercator, ...props })).bounds(geojson);
    const fitted = bounds({ fitGeojson: geojson });
    expect(fitted[1][0]).toBeGreaterThan(300);
    expect(bounds({ domain: geojson })).toEqual(fitted);
    expect(
      bounds({
        domain: geojson,
        fitGeojson: points([
          [50, 50],
          [90, 60],
        ]),
      })
    ).toEqual(fitted);
  });
});
