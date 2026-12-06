import type { ComponentProps, Snippet } from 'svelte';
import type Group from '../../Group/Group.svelte';
import type { TileUrl } from '$lib/utils/tile.svelte.js';
import type { VectorTileDecode } from '$lib/utils/vectorTile.js';

export type GeoTilePropsWithoutHTML = {
  /**
   * The tiles' URLs: an XYZ template (ex. `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, with
   * `{-y}` for TMS rows), a TileJSON URL describing them (ex. `https://tiles.openfreemap.org/planet`,
   * its `maxzoom` the default `maxZoom`), or a function of a tile's column, row, and zoom
   * returning one
   */
  url: TileUrl;
  /**
   * What the tiles are: `'image'` (ex. PNG), `'mvt'` (Mapbox Vector Tiles, drawn with
   * `GeoTileLayer` children, or a default look without them), or a function decoding another
   * vector format's bytes into layers.
   *
   * @default 'image'
   */
  format?: 'image' | 'mvt' | VectorTileDecode;
  /**
   * With a vector `format`, a color filling each tile beneath its layers (ex.
   * `var(--color-surface-100)`), as a style's `background` layer does.  Without one, the map shows
   * through where no layer draws.
   */
  background?: string;
  /** @default 0 */
  zoomDelta?: number;
  /**
   * The deepest zoom the service has: deeper views show its tiles enlarged rather than asking for
   * tiles it doesn't have.  With a TileJSON `url`, its `maxzoom` unless given.
   */
  maxZoom?: number;
  /** @default 256 */
  tileSize?: number;
  /** @default false */
  disableCache?: boolean;
  group?: Partial<ComponentProps<typeof Group>>;
  /** @default false */
  debug?: boolean;
  /**
   * In place of the image tiles, or with `format` a vector one, the layers to draw (ex.
   * `GeoTileLayer`s): with the tiles covering the view, and the map's zoom (for `tileSize`)
   */
  children?: Snippet<[{ tiles: any[]; zoom: number }]>;
};
