import { getContext, setContext } from 'svelte';
import type { LabelCollisions } from 'layerchart/utils/labelCollisions.svelte';
import type { SiblingOrder } from 'layerchart/utils/siblingOrder.svelte';
import type { VectorTileData } from 'layerchart/utils/vectorTile';
import type { Tile } from '../../utils/tiles.js';
import type { GeoTileLayerProps } from '../GeoTileLayer/GeoTileLayer.shared.svelte.js';

/** A vector tile of the service's under the view: its own, or the ancestor deeper ones are drawn from */
export type GeoTileData = {
  key: string;
  tile: Tile;
  data: VectorTileData;
  /**
   * The zoom it stands for, as a style's `minzoom` / `maxzoom` read it: its own, or deeper where
   * it's drawn past the service's deepest (overscaled)
   */
  zoom?: number;
};

/** A `GeoTile` drawing vector tiles in a `WebGL` scene: its `GeoTileLayer`s' props, in order */
export type GeoTileLayers = {
  readonly layers: (() => GeoTileLayerProps)[];
  /** Where its `GeoTileLayer`s and `GeoTileLabels` are declared */
  readonly order: SiblingOrder;
  /** Draw the tiles with a layer's props too, by its `order`, until the returned cleanup runs */
  add(props: () => GeoTileLayerProps, order: () => number): () => void;
  /** The vector tiles under the view, once loaded (with a layer standing its areas up, by `z`) */
  readonly data: GeoTileData[];
  /**
   * The vector tiles to take names from, once loaded (while one `want`s them): those under the
   * view, in a 3D view coarser in the distance and no deeper than the map's `zoom`
   */
  readonly labelData: GeoTileData[];
  /** How many pixels across a tile is at its own zoom (the `GeoTile`'s `tileSize`) */
  readonly tileSize: number;
  /**
   * The map's zoom as its style reads it (as its 512 pixel tiles'), at the middle of the view (in a
   * 3D view, as near or far as the camera sees the ground there)
   */
  readonly zoom: number;
  /** Load the vector tiles' `labelData` (ex. for `GeoTileLabels`), until the returned cleanup runs */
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
   * Where its `GeoTileLabels`' labels are kept from overlapping one another's: made with `make` for
   * the first of them to ask (so a `GeoTile` without labels doesn't load it), and kept as long as
   * the `GeoTile` is, however its labels come and go (ex. as its `style` changes).  `undefined`
   * until it's made, a moment later.
   */
  collisions(make: () => LabelCollisions): LabelCollisions | undefined;
};

const KEY = Symbol('GeoTileLayers');

export function getGeoTileLayers() {
  return getContext<GeoTileLayers | undefined>(KEY);
}

export function setGeoTileLayers(layers: GeoTileLayers) {
  return setContext(KEY, layers);
}
