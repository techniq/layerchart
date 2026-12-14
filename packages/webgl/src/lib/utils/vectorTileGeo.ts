import type { Feature, FeatureCollection, MultiPolygon } from 'geojson';
import type { VectorTileFeature, VectorTileLayer } from 'layerchart/utils/vectorTile';
import { tileLatitude, tileLongitude, type Tile } from './tiles.js';

/** A vector tile's area as GeoJSON, with the feature it's from (for its props to read) */
export type VectorTileGeoFeature = Feature<MultiPolygon> & { feature: VectorTileFeature };

/** Twice a ring's signed area, in tile units (`y` down): positive clockwise on screen */
function ringArea(ring: number[]) {
  let sum = 0;
  for (let i = 0, n = ring.length; i < n; i += 2) {
    const j = (i + 2) % n;
    sum += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
  }
  return sum;
}

/**
 * A ring (flat `[x0, y0, x1, y1, ...]`) clipped to the square `0` to `extent`: tiles overlap their
 * neighbors by a buffer, and a building drawn in both would stand twice there
 */
export function clipRing(ring: number[], extent: number) {
  let points = ring;
  // Against each edge in turn: `axis` 0 is x, 1 is y; `max` keeps what's below `limit`
  for (const [axis, limit, max] of [
    [0, 0, false],
    [0, extent, true],
    [1, 0, false],
    [1, extent, true],
  ] as const) {
    const inside = (i: number) => (max ? points[i + axis] <= limit : points[i + axis] >= limit);
    const out: number[] = [];
    const n = points.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      const a = inside(i);
      const b = inside(j);
      if (a) out.push(points[i], points[i + 1]);
      if (a !== b) {
        // Where the edge from `i` to `j` crosses the limit
        const t = (limit - points[i + axis]) / (points[j + axis] - points[i + axis]);
        out.push(
          points[i] + t * (points[j] - points[i]),
          points[i + 1] + t * (points[j + 1] - points[i + 1])
        );
      }
    }
    points = out;
    if (points.length < 6) return null;
  }
  return points;
}

/**
 * A layer's areas (those `filter` keeps) as GeoJSON longitudes and latitudes, each clipped to its
 * tile, with its rings wound as d3-geo reads them (outer rings one way, holes the other)
 */
export function vectorTileGeoJSON(
  layer: VectorTileLayer,
  [tx, ty, z]: Tile,
  filter?: (feature: VectorTileFeature) => boolean
): FeatureCollection<MultiPolygon> & { features: VectorTileGeoFeature[] } {
  const { extent } = layer;
  const features: VectorTileGeoFeature[] = [];
  for (const feature of layer.features) {
    if (feature.type !== 'Polygon') continue;
    if (filter && !filter(feature)) continue;
    const polygons: number[][][][] = [];
    // Outer rings' sign: as the spec has it (clockwise on screen), else as its first ring's
    let outerSign = 0;
    for (const part of feature.geometry) {
      // Without the repeated closing point
      const open =
        part.length > 2 && part[0] === part[part.length - 2] && part[1] === part[part.length - 1]
          ? part.slice(0, -2)
          : part;
      const area = ringArea(open);
      if (!area) continue;
      outerSign ||= Math.sign(area);
      const outer = Math.sign(area) === outerSign;
      const clipped = clipRing(open, extent);
      if (!clipped) continue;
      // As the spec winds them (an outer ring clockwise on screen, a hole the other way), which
      // is as d3-geo reads them in longitudes and latitudes too
      const wanted = outer ? 1 : -1;
      if (Math.sign(ringArea(clipped)) !== wanted) {
        for (let i = 0, j = clipped.length - 2; i < j; i += 2, j -= 2) {
          [clipped[i], clipped[j]] = [clipped[j], clipped[i]];
          [clipped[i + 1], clipped[j + 1]] = [clipped[j + 1], clipped[i + 1]];
        }
      }
      const ring: number[][] = [];
      for (let i = 0; i < clipped.length; i += 2) {
        ring.push([
          tileLongitude(tx + clipped[i] / extent, z),
          tileLatitude(ty + clipped[i + 1] / extent, z),
        ]);
      }
      ring.push(ring[0]);
      if (outer) polygons.push([ring]);
      // A hole, in the outer ring before it
      else polygons.at(-1)?.push(ring);
    }
    if (!polygons.length) continue;
    features.push({
      type: 'Feature',
      properties: feature.properties,
      geometry: { type: 'MultiPolygon', coordinates: polygons },
      feature,
    });
  }
  return { type: 'FeatureCollection', features };
}
