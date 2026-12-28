import { isScaleLinear } from 'layerchart';
import { wrapTileColumn } from 'layerchart/utils/tile.svelte';

import { mercatorWorld, sampleElevation } from '../../../utils/tiles.js';
import type { Entry } from './entry.js';
import type { TileMap } from './TileMap.svelte.js';

/** A tile's key among the ground's (a number, quicker to find than a string) */
const groundKey = (x: number, y: number, z: number) => (z * 2 ** 24 + y) * 2 ** 24 + x;

/**
 * How steep the ground is taken to be at most (rising over running, true to the world, before
 * the `z` scale exaggerates it): how far along a line of sight `hidden` skips where it's above
 * the ground
 */
const steepest = 2;
/** How many points along a line of sight `hidden` samples the ground at, at most */
const hiddenSteps = 200;

/** The ground the tiles drawn make: how high it is anywhere, and what it hides from the camera */
export class TileGround {
  readonly #map: TileMap;
  readonly #entries: () => Iterable<Entry>;

  /** `entries` are those with terrain, followed as they change */
  constructor(map: TileMap, entries: () => Iterable<Entry>) {
    this.#map = map;
    this.#entries = entries;
    // The camera kept above the terrain, on a flat map
    $effect(() => {
      const heightAt = this.#sight?.heightAt;
      return heightAt && map.scene.addGround(heightAt);
    });
  }

  /**
   * The tiles drawn with elevation, by their `groundKey`, and their zooms, deepest first, and the
   * highest any reaches (in meters)
   */
  readonly #tiles = $derived.by(() => {
    const byKey = new Map<number, Entry>();
    const zooms = new Set<number>();
    let top = -Infinity;
    for (const entry of this.#entries()) {
      if (!entry.elevation || !entry.mesh || entry.backdrop) continue;
      const [x, y, z] = entry.tile;
      byKey.set(groundKey(wrapTileColumn(x, z), y, z), entry);
      zooms.add(z);
      top = Math.max(top, entry.elevation.range[1]);
    }
    return { byKey, zooms: [...zooms].sort((a, b) => b - a), top };
  });

  /**
   * The ground's height (in the chart's `z`) at a spot of the world (as shares of it across and
   * down): the sharpest tile drawn there with elevation's, else `null`.  Made once for many spots.
   */
  readonly #at = $derived.by(() => {
    const { byKey, zooms } = this.#tiles;
    const zScale = this.#map.ctx.zScale;
    // (Built in meters, scaled as each mesh is)
    const zero = Number(zScale(0)) || 0;
    const k = (Number(zScale(1)) || 0) - zero;
    const toZ = isScaleLinear(zScale)
      ? (m: number) => m * k + zero
      : (m: number) => Number(zScale(m));
    const sizes = zooms.map((z) => 2 ** z);
    // Each zoom's tiles' bounds (as shares of the world), to pass over those far from a spot
    const bounds = zooms.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
    for (const [, entry] of byKey) {
      const [column, y, z] = entry.tile;
      const x = wrapTileColumn(column, z);
      const b = bounds[zooms.indexOf(z)];
      const size = 2 ** -z;
      b[0] = Math.min(b[0], x * size);
      b[1] = Math.min(b[1], y * size);
      b[2] = Math.max(b[2], (x + 1) * size);
      b[3] = Math.max(b[3], (y + 1) * size);
    }
    // Around the world, on a map running on past its edge
    const wraps = this.#map.turn !== 0;
    return (across: number, wy: number) => {
      const wx = wraps ? across - Math.floor(across) : across;
      for (let z = 0; z < zooms.length; z++) {
        const b = bounds[z];
        if (wx < b[0] || wy < b[1] || wx >= b[2] || wy >= b[3]) continue;
        const fx = wx * sizes[z];
        const fy = wy * sizes[z];
        const x = Math.floor(fx);
        const y = Math.floor(fy);
        const elevation = byKey.get(groundKey(x, y, zooms[z]))?.elevation;
        if (!elevation) continue;
        const { data, part } = elevation;
        return toZ(
          sampleElevation(data, part.u0 + (fx - x) * part.size, part.v0 + (fy - y) * part.size)
        );
      }
      return null;
    };
  });

  /** The ground's height at a longitude / latitude: the sharpest tile drawn there with elevation's */
  height(longitude: number, latitude: number) {
    if (!this.#tiles.zooms.length) return 0;
    return this.#at(...mercatorWorld(longitude, latitude)) ?? 0;
  }

  /**
   * What `hidden` reads, once for each frame's labels: the ground's height at a spot of the chart
   * (`x` across, `y` down: found in the world straight from there, on a flat map placing tiles
   * whole), how steep it can be there in the chart's pixels, and its highest
   */
  readonly #sight = $derived.by(() => {
    const { ctx, sphere, wholeTiles } = this.#map;
    const projection = ctx.geo.projection;
    const invert = projection?.invert;
    const { zooms, top } = this.#tiles;
    if (!projection || !invert || !zooms.length || sphere) return null;
    const viaInvert = (x: number, y: number) => {
      const at = invert([x, y]);
      return at ? mercatorWorld(at[0], at[1]) : null;
    };
    // The middle of the plot, and spots a pixel across and down from it
    const [mx, my] = [ctx.width / 2, ctx.height / 2];
    const middle = invert([mx, my]);
    const [o, across, down] = [viaInvert(mx, my), viaInvert(mx + 1, my), viaInvert(mx, my + 1)];
    if (!middle || !o || !across || !down) return null;
    // (The short way, from one side of 180° to the other)
    const short = (d: number) => d - Math.round(d);
    const [ax, ay] = [short(across[0] - o[0]), across[1] - o[1]];
    const [bx, by] = [short(down[0] - o[0]), down[1] - o[1]];
    const ground = this.#at;
    const heightAt = wholeTiles
      ? (x: number, y: number) =>
          ground(o[0] + (x - mx) * ax + (y - my) * bx, o[1] + (x - mx) * ay + (y - my) * by)
      : (x: number, y: number) => {
          const at = viaInvert(x, y);
          return at && ground(at[0], at[1]);
        };
    // Pixels across a meter there (a hundredth of a degree north being 1113 meters), and up one
    const north = projection([middle[0], middle[1] + 0.01]);
    const there = projection(middle);
    if (!north || !there) return null;
    const acrossMeter = Math.hypot(north[0] - there[0], north[1] - there[1]) / 1113.2;
    const [low, high] = (ctx.zDomain ?? [0, 1]).map(Number);
    const upMeter = Math.abs(
      (Number(ctx.zScale(high)) - Number(ctx.zScale(low))) / (high - low || 1)
    );
    if (!(acrossMeter > 0)) return null;
    return {
      heightAt,
      slope: (steepest * upMeter) / acrossMeter,
      top: Number(ctx.zScale(top)),
    };
  });

  /**
   * Whether the terrain hides a point of the chart (`x` across, `y` down, `z` up) from the camera:
   * the ground rising above the line of sight somewhere along it, on a flat map
   */
  hidden(x: number, y: number, z: number) {
    const { scene, sphere } = this.#map;
    // (Without terrain, before reading the camera: called for each label's points)
    if (!this.#tiles.zooms.length || sphere) return false;
    const camera = scene.camera;
    const look = this.#sight;
    if (!camera || !look) return false;
    const { heightAt, slope, top } = look;
    // The camera in the chart's coordinates, and the line of sight from it
    const ex = camera.position.x - scene.root.position.x;
    const ey = camera.position.z - scene.root.position.z;
    const ez = camera.position.y - scene.root.position.y;
    const [dx, dy, dz] = [x - ex, y - ey, z - ez];
    const run = Math.hypot(dx, dy);
    if (!run) return false;
    // Along it, short of the point itself (just above the ground), from where it comes down to
    // the highest ground: at each spot, on as far as the ground could rise to it, so seldom where
    // it's well above the ground and often where near (as a ridge it passes just over)
    let t = ez <= top ? 0 : dz < 0 ? (ez - top) / -dz : 1;
    const end = 0.98;
    // How fast the ground could close in on it, a pixel across
    const closing = Math.max(slope - dz / run, slope / 10);
    while (t < end) {
      const gap = ez + dz * t + 1 - (heightAt(ex + dx * t, ey + dy * t) ?? 0);
      if (gap < 0) return true;
      t += Math.max(1 / hiddenSteps, gap / closing / run);
    }
    return false;
  }
}
