import type { ComponentProps, Snippet } from 'svelte';
import type Group from '../../Group/Group.svelte';
import type { TileLoad, TileUrl } from '$lib/utils/tile.svelte.js';
import type { AttributionCredits } from '$lib/utils/attribution.svelte.js';
import type { VectorTileDecode } from '$lib/utils/vectorTile.js';
import type { GeoTileIdle } from '$lib/utils/tileIdle.svelte.js';
import type { MapStyle } from '$lib/utils/mapStyle.js';

export type GeoTilePropsWithoutHTML = {
  /**
   * The tiles' URLs: an XYZ template (ex. `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, with
   * `{-y}` for TMS rows), a TileJSON URL describing them (ex. `https://tiles.openfreemap.org/planet`,
   * its `maxzoom` the default `maxZoom`), or a function of a tile's column, row, and zoom
   * returning one.  With a `style`, its vector source's unless given.
   */
  url?: TileUrl;
  /**
   * Load each tile's bytes yourself, in place of fetching `url` (ex. from a PMTiles archive, read
   * with range requests by the `pmtiles` library): given its column, row, zoom, and an abort
   * `signal`, its bytes (an image's, or a vector tile's), or `null` where there's none.  Give
   * `maxZoom` too, as there's no TileJSON to read it from.
   */
  load?: TileLoad;
  /**
   * A MapLibre style (or its URL, ex. `https://tiles.openfreemap.org/styles/liberty`) to draw its
   * vector source's tiles with: its areas, lines, and names, in its colors, beneath any children.
   * A subset of the style spec (https://maplibre.org/maplibre-style-spec/) is read: `fill`, `line`,
   * and `symbol` layers' text, with their expressions and filters (in a `WebGL` scene, its
   * `fill-extrusion` layers stood up too).  Icons, patterns, and fonts aren't.
   */
  style?: string | MapStyle;
  /**
   * What the tiles are: `'image'` (ex. PNG), `'mvt'` (Mapbox Vector Tiles, drawn with
   * `GeoTileLayer` children, or a default look without them), or a function decoding another
   * vector format's bytes into layers.
   *
   * @default 'image' (`'mvt'` with a `style`)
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
  /**
   * Who to credit for the tiles in the chart's `Attribution`: credits to list, or a string (text, or
   * HTML with links, as services give it).  With a TileJSON `url` or a `style`, what it says to
   * unless given.
   */
  attribution?: AttributionCredits;
  /** @default 256 (512 with a `style`, as its zooms are) */
  tileSize?: number;
  /** @default false */
  disableCache?: boolean;
  group?: Partial<ComponentProps<typeof Group>>;
  /** @default false */
  debug?: boolean;
  /**
   * In place of the image tiles, or with `format` a vector one, the layers to draw (ex.
   * `GeoTileLayer`s): with the tiles covering the view, and the map's zoom (for `tileSize`).  On a
   * map centered elsewhere than longitude 0, columns run on past the world's edge (below `0`, or
   * from `2 ** z`)
   */
  children?: Snippet<[{ tiles: any[]; zoom: number }]>;
  /**
   * Called once everything in view is loaded and drawn (its tiles, and with a `style`, its names and
   * icons), and again each time the view or its size changes, once it settles.  What couldn't be
   * loaded doesn't hold it up: its `errors` say why, and are empty when all was.
   */
  onIdle?: (idle: GeoTileIdle) => void;
};
