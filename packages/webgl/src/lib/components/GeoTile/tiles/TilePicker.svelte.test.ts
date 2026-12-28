import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { geoMercator } from 'd3-geo';
import { scaleLinear } from 'd3-scale';
import { Group, PerspectiveCamera, Vector3 } from 'three';

import { tileLatitude, tileLongitude, type Tile } from '../../../utils/tiles.js';
import type { TileMap } from './TileMap.svelte.js';
import { TilePicker } from './TilePicker.svelte.js';

/** How many pixels across each tile picked looks, in a 1920 × 1080 view of the Alps tilted low */
function pick({ turned = 0, tileSize = 256 } = {}) {
  const [width, height] = [1920, 1080];
  const spot: [number, number] = [6.03, 45.06];
  // About 4.2km across
  const projection = geoMercator()
    .center(spot)
    .scale((width * 40_075_017 * Math.cos((spot[1] * Math.PI) / 180)) / 4200 / (2 * Math.PI))
    .translate([width / 2, height / 2]);
  const place = (longitude: unknown, latitude: unknown, up: number) => {
    const [x, y] = projection([Number(longitude), Number(latitude)])!;
    return [x, up, y];
  };
  const fov = 40;
  const camera = new PerspectiveCamera(fov, width / height, 1, 1e6);
  const target = new Vector3(width / 2, 0, height / 2);
  const [polar, azimuth] = [(62 * Math.PI) / 180, (turned * Math.PI) / 180];
  const focal = height / 2 / Math.tan((fov * Math.PI) / 360);
  camera.position
    .set(Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth))
    .multiplyScalar(focal)
    .add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();

  const map = {
    ctx: {
      view: {},
      geo: { projection },
      box: { height },
      zScale: scaleLinear([0, 5000], [0, 5000 * (width / 4200)]),
      zDomain: [0, 5000],
    },
    scene: { camera, fitted: true, root: new Group(), height, cameraVersion: 0 },
    sphere: null,
    wholeTiles: true,
    turn: 0,
    placer: () => place,
  } as unknown as TileMap;

  /** As high as the ground reaches: 300 meters */
  const ground = 300 * (width / 4200);

  let tiles: Tile[] = [];
  const cleanup = $effect.root(() => {
    const picker = new TilePicker(map, {
      tileSize,
      zoomDelta: 0,
      deepest: 22,
      ahead: [],
      landing: [],
      terrain: true,
      // A valley floor, up to 300 meters
      rangeOf: () => [0, 300],
    });
    tiles = picker.tiles;
  });
  flushSync();
  cleanup();

  /** About how many screen pixels across a tile looks, from the nearest of its ground */
  const across = ([x, y, z]: Tile) => {
    const [x0, , y0] = place(tileLongitude(x, z), tileLatitude(y, z), 0);
    const [x1, , y1] = place(tileLongitude(x + 1, z), tileLatitude(y + 1, z), 0);
    const { x: cx, y: cy, z: cz } = camera.position;
    const away = Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(y0 - cz, 0, cz - y1));
    // (Not the one beneath the camera, kept for the ground there though it's out of view)
    if (!away) return null;
    return ((x1 - x0) * focal) / Math.hypot(away, cy - ground);
  };
  return tiles.map(across).filter((size) => size != null);
}

describe('TilePicker', () => {
  // (Which tiles are found first, and so ran out of tiles to split into, went by the way it's turned)
  for (const turned of [0, 90, 180, 270]) {
    it(`splits all a large view tilted low sees, turned ${turned}°`, () => {
      const sizes = pick({ turned });
      expect(sizes.length).toBeGreaterThan(200);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(256);
    });

    it(`draws a view wanting too many tiles a little coarser all over, turned ${turned}°`, () => {
      const sizes = pick({ turned, tileSize: 64 });
      expect(sizes.length).toBeGreaterThan(400);
      expect(sizes.length).toBeLessThanOrEqual(512);
      expect(Math.max(...sizes) / Math.min(...sizes)).toBeLessThan(2.5);
    });
  }
});
