import { isScaleLinear, type getChartContext } from 'layerchart';

import type { SceneState } from '../../../contexts/scene.svelte.js';
import { getSphere } from '../../../utils/globe.js';
import { placer } from '../../../utils/marks.js';
import { placesTilesWhole, type Tile } from '../../../utils/tiles.js';

/** The map a `GeoTile`'s tiles are drawn on: how the chart places them, and their heights */
export class TileMap {
  readonly ctx: ReturnType<typeof getChartContext>;
  readonly scene: SceneState;

  constructor(ctx: ReturnType<typeof getChartContext>, scene: SceneState) {
    this.ctx = ctx;
    this.scene = scene;
  }

  /** The globe they're on, if it's one */
  readonly sphere = $derived.by(() => getSphere(this.ctx));

  /** Whether the chart's projection places tiles whole, on a flat map (see `placesTilesWhole`) */
  readonly wholeTiles = $derived.by(
    () => !this.sphere && placesTilesWhole(this.ctx.geo.projection)
  );

  /**
   * How far around the world (as a share of it) a flat map's center is from longitude 0: none,
   * unless its projection is rotated (ex. `geoMercator().rotate([180, 0])`, centered on the
   * Pacific).  Its tiles' columns run on past the world's edge, half a world either side of there.
   */
  readonly turn = $derived.by(() => {
    const projection = this.ctx.geo.projection;
    const [yaw] = projection?.rotate?.() ?? [0];
    if (!yaw || !projection || !this.wholeTiles) return 0;
    const [zero, center] = [projection([0, 0]), projection([-yaw, 0])];
    if (!zero || !center) return 0;
    return (center[0] - zero[0]) / (projection.scale() * 2 * Math.PI);
  });

  /** The part of a tile across that's on the map (as shares of it), whose edges can cut through it */
  shown([x, , z]: Tile): [from: number, to: number] {
    if (!this.turn) return [0, 1];
    const from = this.turn * 2 ** z - x;
    return [Math.max(0, from), Math.min(1, from + 2 ** z)];
  }

  /** Whether any of a tile is on the map: within half a world of its center */
  onMap([x, y, z]: Tile) {
    const from = x / 2 ** z - this.turn;
    return y >= 0 && y < 2 ** z && from < 1 - 1e-9 && from + 2 ** -z > 1e-9;
  }

  /**
   * On a flat map with a linear `z` scale, tiles are built with their heights in meters, and the
   * scale applied as each mesh's own height scale and offset: so a new `z` scale (as tiles load,
   * or an exaggeration changes) only rescales them, rather than building every tile again
   */
  readonly inMeters = $derived.by(() => !this.sphere && isScaleLinear(this.ctx.zScale));

  /** The `z` scale as a scale and offset, `meters × k + b` pixels */
  readonly heightScale = $derived.by(() => {
    const zero = Number(this.ctx.zScale(0)) || 0;
    const k = (Number(this.ctx.zScale(1)) || 0) - zero;
    // Flattened to nothing would leave nothing to pick (it can't be inverted)
    return { k: Math.abs(k) > 1e-9 ? k : 1e-9, b: zero };
  });

  /** What the projection does, rather than which object it is (one can be made again the same) */
  readonly projectionKey = $derived.by(() => {
    const p = this.ctx.geo.projection as any;
    if (!p) return '';
    return JSON.stringify([p.scale?.(), p.translate?.(), p.rotate?.(), p.center?.()]);
  });

  /** Where in the scene a longitude, latitude and height are */
  placer(): ReturnType<typeof placer> {
    const place = placer(this.ctx, this.sphere);
    const { turn } = this;
    if (!turn) return place;
    // Tiles' longitudes run on past 180°, where a projection would bring them back around: placed
    // as far along from its center instead
    const projection = this.ctx.geo.projection!;
    const center = turn * 360;
    const [from, to] = [projection([center, 0])!, projection([center + 90, 0])!];
    const [ex, ey] = [(to[0] - from[0]) / 90, (to[1] - from[1]) / 90];
    return (longitude, latitude, height) => {
      const along = Number(longitude) - center;
      const [x, up, y] = place(center, latitude, height);
      return [x + along * ex, up, y + along * ey];
    };
  }
}
