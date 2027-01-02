import { describe, expect, it } from 'vitest';
import { geoArea, geoBounds } from 'd3-geo';
import type { VectorTileLayer } from 'layerchart/utils/vectorTile';
import { clipRing, vectorTileGeoJSON } from './vectorTileGeo.js';

/** A layer of one polygon with these rings (flat `[x0, y0, ...]`, in tile units) */
const layerOf = (...rings: number[][]): VectorTileLayer => ({
  name: 'building',
  extent: 4096,
  features: [{ layer: 'building', type: 'Polygon', properties: { height: 20 }, geometry: rings }],
});

/** A square ring, clockwise on screen (`y` down) as the spec winds outer rings, or the other way */
const square = (x0: number, y0: number, x1: number, y1: number, clockwise = true) => {
  const ring = clockwise
    ? [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]
    : [x0, y0, x0, y1, x1, y1, x1, y0, x0, y0];
  return ring;
};

describe('clipRing', () => {
  it('keeps a ring inside the tile as it is', () => {
    expect(clipRing([10, 10, 20, 10, 20, 20, 10, 20], 4096)).toEqual([
      10, 10, 20, 10, 20, 20, 10, 20,
    ]);
  });

  it('clips a ring reaching into the buffer past the tile to its edge', () => {
    const clipped = clipRing([-64, 10, 100, 10, 100, 20, -64, 20], 4096)!;
    expect(Math.min(...clipped.filter((_, i) => i % 2 === 0))).toBe(0);
    expect(Math.max(...clipped.filter((_, i) => i % 2 === 0))).toBe(100);
  });

  it('drops a ring wholly in the buffer', () => {
    expect(clipRing([4100, 10, 4150, 10, 4150, 20, 4100, 20], 4096)).toBeNull();
  });
});

describe('vectorTileGeoJSON', () => {
  // Zoom 14 by San Francisco
  const tile: [number, number, number] = [2620, 6332, 14];

  it('turns a building into a small area where its tile lies, wound as d3-geo reads it', () => {
    const { features } = vectorTileGeoJSON(layerOf(square(1000, 1000, 1100, 1100)), tile);
    expect(features).toHaveLength(1);
    // Not the world but it (as a ring wound the other way would be)
    expect(geoArea(features[0])).toBeLessThan(1e-8);
    expect(geoArea(features[0])).toBeGreaterThan(0);
    const [[west, south], [east, north]] = geoBounds(features[0]);
    expect(west).toBeGreaterThan(-122.5);
    expect(east).toBeLessThan(-122.3);
    expect(south).toBeGreaterThan(37.7);
    expect(north).toBeLessThan(37.9);
    // The feature it's from, for props to read
    expect(features[0].feature.properties.height).toBe(20);
  });

  it('keeps holes, wound the other way, in the outer ring before them', () => {
    const { features } = vectorTileGeoJSON(
      layerOf(square(1000, 1000, 1400, 1400), square(1100, 1100, 1200, 1200, false)),
      tile
    );
    const [polygon] = features[0].geometry.coordinates;
    expect(polygon).toHaveLength(2);
    const solid = vectorTileGeoJSON(layerOf(square(1000, 1000, 1400, 1400)), tile).features[0];
    // The hole takes its share out
    expect(geoArea(features[0])).toBeCloseTo(geoArea(solid) * (15 / 16), 12);
  });

  it('reads rings wound against the spec by their first ring', () => {
    const { features } = vectorTileGeoJSON(layerOf(square(1000, 1000, 1100, 1100, false)), tile);
    expect(geoArea(features[0])).toBeLessThan(1e-8);
  });

  it('leaves out lines and points, and those `filter` drops', () => {
    const layer: VectorTileLayer = {
      ...layerOf(square(1000, 1000, 1100, 1100)),
      features: [
        ...layerOf(square(1000, 1000, 1100, 1100)).features,
        { layer: 'building', type: 'LineString', properties: {}, geometry: [[0, 0, 10, 10]] },
      ],
    };
    expect(vectorTileGeoJSON(layer, tile).features).toHaveLength(1);
    expect(vectorTileGeoJSON(layer, tile, () => false).features).toHaveLength(0);
  });
});
