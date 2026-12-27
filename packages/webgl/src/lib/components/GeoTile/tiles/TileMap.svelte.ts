import { isScaleLinear, type getChartContext } from 'layerchart';

import type { SceneState } from '../../../contexts/scene.svelte.js';
import { getSphere } from '../../../utils/globe.js';
import { placer } from '../../../utils/marks.js';
import { placesTilesWhole } from '../../../utils/tiles.js';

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
  placer() {
    return placer(this.ctx, this.sphere);
  }
}
