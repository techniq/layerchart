import { getContext, setContext } from 'svelte';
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
   * The vector tiles under the view, once loaded (with a layer standing its areas up, by `z`, to
   * build them from), each once
   */
  readonly data: GeoTileData[];
};

const KEY = Symbol('GeoTileLayers');

export function getGeoTileLayers() {
  return getContext<GeoTileLayers | undefined>(KEY);
}

export function setGeoTileLayers(layers: GeoTileLayers) {
  return setContext(KEY, layers);
}
