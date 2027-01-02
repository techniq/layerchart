import {
  geoAlbersUsa,
  geoMercator,
  geoNaturalEarth1,
  geoOrthographic,
  geoStereographic,
  type GeoProjection,
} from 'd3-geo';
import { describe, expect, it } from 'vitest';

import { mapGrid, type MapGrid } from './mapGrid.js';

const size = 200;
const equirectangular = (lon: number, lat: number) => [(lon + 180) / 360, (lat + 90) / 180];
const fit = (projection: GeoProjection) =>
  projection.fitSize([size, size], { type: 'Sphere' } as any);
const grid = (projection: GeoProjection, uvOf = equirectangular) =>
  mapGrid({ projection, uvOf, width: size, height: size, pixelSize: 8 });

/** The points of cells drawn: those with every corner on the map */
function drawn({ columns, rows, points, lonLat }: MapGrid) {
  const found = new Map<number, [number, number]>();
  for (let j = 0; j < rows - 1; j++)
    for (let i = 0; i < columns - 1; i++) {
      const k = j * columns + i;
      const corners = [k, k + 1, k + columns, k + columns + 1];
      if (corners.every((k) => !Number.isNaN(lonLat[k * 2])))
        for (const k of corners) found.set(k, [points[k * 2], points[k * 2 + 1]]);
    }
  return [...found.values()];
}
const fromCenter = ([x, y]: [number, number]) => Math.hypot(x - size / 2, y - size / 2);

describe('mapGrid', () => {
  it("should end on a globe's edge, neither past it nor in steps short of it", () => {
    for (const rotate of [
      [0, 0],
      [170, -40],
    ] as [number, number][]) {
      const points = drawn(grid(fit(geoOrthographic().rotate(rotate))));
      expect(Math.max(...points.map(fromCenter))).toBeLessThan(size / 2 + 0.2);
      // All the way around it
      for (let angle = 0; angle < 360; angle += 15) {
        const x = size / 2 + (size / 2) * Math.cos((angle * Math.PI) / 180);
        const y = size / 2 + (size / 2) * Math.sin((angle * Math.PI) / 180);
        const nearest = Math.min(...points.map((p) => Math.hypot(p[0] - x, p[1] - y)));
        expect(nearest, `${rotate} at ${angle}°`).toBeLessThan(6);
      }
    }
  });

  it("should stop at a projection's `clipAngle`", () => {
    const points = drawn(grid(fit(geoStereographic().clipAngle(142))));
    const furthest = Math.max(...points.map(fromCenter));
    expect(furthest).toBeLessThan(size / 2 + 0.5);
    expect(furthest).toBeGreaterThan(size / 2 - 0.5);
  });

  it('should reach both sides of a world map, turned or not', () => {
    for (const rotate of [0, 100]) {
      const xs = drawn(grid(fit(geoNaturalEarth1().rotate([rotate, 0])))).map((p) => p[0]);
      expect(Math.min(...xs)).toBeLessThan(0.5);
      expect(Math.max(...xs)).toBeGreaterThan(size - 0.5);
    }
  });

  it("should end at the image's edge, short of the map's", () => {
    // Tiles stop at ±85.05°
    const mercator = geoMercator()
      .scale(1 / (2 * Math.PI))
      .translate([0.5, 0.5]);
    const { lonLat } = grid(fit(geoOrthographic()), (lon, lat) => {
      const [u, v] = mercator([lon, lat])!;
      return [u, 1 - v];
    });
    const latitudes = [...lonLat].filter((_, i) => i % 2 && !Number.isNaN(lonLat[i]));
    expect(Math.max(...latitudes)).toBeGreaterThan(80);
    expect(Math.max(...latitudes)).toBeLessThanOrEqual(85.06);
  });

  it('should work with a composite projection', () => {
    const { lonLat } = grid(geoAlbersUsa().scale(250).translate([100, 100]) as GeoProjection);
    expect([...lonLat].some((value) => !Number.isNaN(value))).toBe(true);
  });
});
