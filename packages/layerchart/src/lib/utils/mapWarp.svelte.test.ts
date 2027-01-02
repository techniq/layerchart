import {
  geoAlbersUsa,
  geoMercator,
  geoNaturalEarth1,
  geoOrthographic,
  geoPath,
  type GeoProjection,
} from 'd3-geo';
import { describe, expect, it } from 'vitest';

import { MapWarp, warpShapes } from './mapWarp.js';
import { placesTilesWhole } from './tile.svelte.js';
import type { VectorTileFeature } from './vectorTile.js';

const globe = () => geoOrthographic().translate([200, 200]).scale(200);
const area = { x: 0, y: 0, width: 400, height: 400 };

const polygon = (...geometry: number[][]): VectorTileFeature => ({
  layer: 'land',
  type: 'Polygon',
  properties: {},
  geometry,
});

/** The size of what's drawn, in square pixels */
function size(draw: (context: any) => void) {
  let doubled = 0;
  let start = [0, 0];
  let last = start;
  const to = (point: number[]) => {
    doubled += last[0] * point[1] - point[0] * last[1];
    last = point;
  };
  draw({
    beginPath() {},
    moveTo(x: number, y: number) {
      to(start);
      start = last = [x, y];
    },
    lineTo: (x: number, y: number) => to([x, y]),
    arc() {},
    closePath: () => to(start),
  });
  to(start);
  return Math.abs(doubled / 2);
}

const filled = (projection: GeoProjection, area: GeoJSON.Polygon) =>
  size((context) => new MapWarp(projection).fill([area], context));

describe('placesTilesWhole', () => {
  it('is only so of Web Mercator, wherever it is centered', () => {
    expect(placesTilesWhole(geoMercator())).toBe(true);
    expect(placesTilesWhole(geoMercator().rotate([130, 0]).scale(5000))).toBe(true);
    expect(placesTilesWhole(geoMercator().rotate([0, 30]))).toBe(false);
    for (const projection of [geoOrthographic, geoNaturalEarth1, geoAlbersUsa])
      expect(placesTilesWhole(projection())).toBe(false);
  });
});

describe('MapWarp', () => {
  it('finds places on the side of a globe facing the viewer, and none past its edge', () => {
    const warp = new MapWarp(globe().rotate([-90, 0]));
    const [u, v] = warp.locate(200, 200)!;
    expect(u).toBeCloseTo(0.75);
    expect(v).toBeCloseTo(0.5);
    expect(warp.locate(5, 5)).toBeNull();
    expect(warp.place(0.75, 0.5)!.map(Math.round)).toEqual([200, 200]);
    // Round the back
    expect(warp.place(0.25, 0.5)).toBeNull();
  });

  it('covers what is shown with tiles that neither overlap nor leave gaps, coarser near a pole', () => {
    const warp = new MapWarp(globe().rotate([0, -60]));
    const options = { tileSize: 64 };
    const tileAt = warp.tileAt(options);
    const tiles = warp.tiles(area, options);
    const deepest = Math.max(...tiles.map(([, , z]) => z));
    expect(tileAt(0.5, 0.5)[2]).toBe(deepest);
    expect(tileAt(0.5, 0.01)[2]).toBeLessThan(deepest);
    for (const [x, y, z] of tiles) {
      // Everywhere in a tile picks that tile
      for (const [across, down] of [
        [0.01, 0.01],
        [0.99, 0.99],
        [0.5, 0.5],
      ])
        expect(tileAt((x + across) / 2 ** z, (y + down) / 2 ** z)).toEqual([x, y, z]);
    }
  });

  it('fills areas at the edge of a globe, and never all but them', () => {
    // An outline cut to a tile, doubling back along the tile's edge where that crosses the globe's
    const sliver: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [40.31982421875, 40.97989806962013],
          [40.31982421875, 40.97989806962013],
          [40.23193359375, 40.93011520598305],
          [40.14404296875, 40.91351257612758],
          [40.089111328125, 40.92181441237851],
          [40.0341796875, 40.963307953073524],
          [39.88037109375, 40.9550113304862],
          [39.83642578125, 40.97989806962013],
          [39.83642578125, 40.97989806962013],
          [39.375, 40.97989806962013],
          [38.759765625, 40.97989806962013],
          [38.759765625, 40.97989806962013],
          [38.759765625, 40.97989806962013],
          [39.375, 40.97989806962013],
          [40.31982421875, 40.97989806962013],
        ],
      ],
    };
    const projection = globe().rotate([48.36590989882404, 2.923834767622793]);
    expect(filled(projection, sliver)).toBeLessThan(1);
    // (Where `d3-geo` fills the globe)
    expect(size((context) => geoPath(projection, context as any)(sliver))).toBeGreaterThan(100_000);
  });

  it('fills the part of an area facing the viewer, and nothing for one behind', () => {
    const square: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-20, -20],
          [-20, 20],
          [20, 20],
          [20, -20],
          [-20, -20],
        ],
      ],
    };
    const whole = filled(globe(), square);
    const half = filled(globe().rotate([90, 0]), square);
    expect(whole).toBeGreaterThan(10_000);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(whole / 4);
    expect(filled(globe().rotate([180, 0]), square)).toBe(0);
    expect(new MapWarp(globe()).fill([square])).toMatch(/^M.*L/);
    expect(new MapWarp(globe().rotate([180, 0])).fill([square])).toBe('');
  });

  it('picks no deeper than `maxZoom`', () => {
    const tiles = new MapWarp(globe().scale(5000)).tiles(area, { tileSize: 256, maxZoom: 3 });
    expect(new Set(tiles.map(([, , z]) => z))).toEqual(new Set([3]));
  });

  it("draws the globe's image tiles, each from where it is on them", () => {
    const warp = new MapWarp(globe());
    const buffer = document.createElement('canvas');
    const solid = (r: number, b: number) => ({
      data: new Uint8ClampedArray(Array.from({ length: 16 }, () => [r, 0, b, 255]).flat()),
      width: 4,
      height: 4,
    });
    const [west, east] = [solid(255, 0), solid(0, 255)];
    warp.drawImages(buffer, area, 1, { tileSize: 256 }, (tile) => ({
      pixels: tile[0] < 2 ** (tile[2] - 1) ? west : east,
      tile,
    }));
    const { data } = buffer.getContext('2d')!.getImageData(0, 0, 400, 400);
    const at = (x: number, y: number) => [...data.slice((y * 400 + x) * 4, (y * 400 + x) * 4 + 4)];
    for (const y of [20, 200, 380]) {
      expect(at(190, y)).toEqual([255, 0, 0, 255]);
      expect(at(210, y)).toEqual([0, 0, 255, 255]);
    }
    expect(at(5, 5)[3]).toBe(0);
    // No holes in it
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++)
        if (Math.hypot(x + 0.5 - 200, y + 0.5 - 200) < 198 && !data[(y * 400 + x) * 4 + 3])
          expect.fail(`nothing drawn at ${x}, ${y}`);
  });
});

describe('warpShapes', () => {
  const tile = { tile: [1, 1, 2] as [number, number, number], extent: 4096, view: [0, 0, 1] };

  it('fills an area rather than the rest of the globe, whichever way its rings run', () => {
    const warp = new MapWarp(globe().rotate([45, -30]));
    const square = [1024, 1024, 3072, 1024, 3072, 3072, 1024, 3072, 1024, 1024];
    const reversed = [1024, 1024, 1024, 3072, 3072, 3072, 3072, 1024, 1024, 1024];
    const paths = [square, reversed].map((ring) => {
      const { areas } = warpShapes([polygon(ring)], tile);
      expect(areas).toHaveLength(1);
      const path = new Path2D(warp.path(areas[0]));
      const context = document.createElement('canvas').getContext('2d')!;
      return [
        context.isPointInPath(path, ...warp.place((1 + 0.5) / 4, (1 + 0.5) / 4)!),
        context.isPointInPath(path, ...warp.place((1 + 0.1) / 4, (1 + 0.1) / 4)!),
      ];
    });
    expect(paths).toEqual([
      [true, false],
      [true, false],
    ]);
  });

  it('keeps holes in the area around them', () => {
    const outside = [0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0];
    const hole = [1024, 1024, 1024, 3072, 3072, 3072, 3072, 1024, 1024, 1024];
    const { areas } = warpShapes([polygon(outside, hole)], tile);
    expect(areas).toHaveLength(1);
    expect((areas[0] as GeoJSON.Polygon).coordinates).toHaveLength(2);
  });

  it('cuts areas at the tile, meeting the next one at the same points, and strokes none of the cut', () => {
    const across = polygon([-64, 1000, 4160, 1200, 4160, 3000, -64, 2800, -64, 1000]);
    const [west, east] = ([1, 2] as const).map((x) =>
      warpShapes([across], { ...tile, tile: [x, 1, 2] })
    );
    /** The latitudes of its points along longitude 0 */
    const along = ({ areas }: typeof west) =>
      new Set(
        (areas[0] as GeoJSON.Polygon).coordinates[0]
          .filter(([longitude]) => longitude === 0)
          .map(([, latitude]) => latitude.toFixed(9))
      );
    const [ours, theirs] = [along(west), along(east)];
    // (But for where the outline meets the edge, which differs here)
    expect([...ours].filter((latitude) => theirs.has(latitude)).length).toBeGreaterThan(4);
    for (const line of west.lines) {
      const { coordinates } = line as GeoJSON.LineString;
      expect(coordinates.every(([longitude]) => longitude === 0)).toBe(false);
      expect(coordinates.every(([longitude]) => longitude >= -90 && longitude <= 0)).toBe(true);
    }
  });

  it('reaches the poles, past where Web Mercator stops', () => {
    const all = polygon([-64, -64, 4160, -64, 4160, 4160, -64, 4160, -64, -64]);
    const { areas } = warpShapes([all], { ...tile, tile: [1, 0, 2] });
    const latitudes = (areas[0] as GeoJSON.Polygon).coordinates[0].map(([, latitude]) => latitude);
    expect(Math.max(...latitudes)).toBe(90);
  });
});
