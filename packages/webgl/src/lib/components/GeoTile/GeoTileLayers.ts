import { getContext, setContext } from 'svelte';
import type { LabelCollisions } from 'layerchart/utils/labelCollisions.svelte';
import type { VectorTileData } from 'layerchart/utils/vectorTile';
import type { Tile } from '../../utils/tiles.js';
import type { GeoTileLayerProps } from '../GeoTileLayer/GeoTileLayer.shared.svelte.js';

/** A vector tile of the service's under the view: its own, or the ancestor deeper ones are drawn from */
export type GeoTileData = { key: string; tile: Tile; data: VectorTileData };

/** A `GeoTile` drawing vector tiles in a `WebGL` scene: its `GeoTileLayer`s' props, in order */
export type GeoTileLayers = {
  readonly layers: (() => GeoTileLayerProps)[];
  /** Draw the tiles with a layer's props too (after those before it), until the returned cleanup runs */
  add(props: () => GeoTileLayerProps): () => void;
  /**
   * The vector tiles under the view, once loaded (with a layer standing its areas up, by `z`, or
   * while one `want`s them), each once
   */
  readonly data: GeoTileData[];
  /** Load the vector tiles' `data` (ex. for `GeoTileLabels`), until the returned cleanup runs */
  want(): () => void;
  /**
   * How high the ground is at a longitude / latitude, in pixels (out from the globe on one): the
   * terrain of the sharpest tile drawn there with elevation, else `0`
   */
  ground(longitude: number, latitude: number): number;
  /**
   * Whether the terrain hides a point of the chart (`x` across, `y` down, `z` up) from the camera,
   * on a flat map (ex. a label behind a ridge)
   */
  hidden(x: number, y: number, z: number): boolean;
  /**
   * Its `GeoTileLabels`' labels, kept from overlapping one another's: made by the first of them
   * (so a `GeoTile` without labels doesn't load it)
   */
  collisions?: LabelCollisions;
};

const KEY = Symbol('GeoTileLayers');

export function getGeoTileLayers() {
  return getContext<GeoTileLayers | undefined>(KEY);
}

export function setGeoTileLayers(layers: GeoTileLayers) {
  return setContext(KEY, layers);
}
