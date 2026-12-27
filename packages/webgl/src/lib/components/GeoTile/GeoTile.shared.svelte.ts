import type { Snippet } from 'svelte';
import type { Camera } from 'three';
import type { GroupProps } from 'layerchart';
import type { TileLoad, TileUrl } from 'layerchart/utils/tile.svelte';
import type { GeoTileIdle } from 'layerchart/utils/tileIdle.svelte';
import type { AttributionCredits } from 'layerchart';
import type { VectorTileDecode } from 'layerchart/utils/vectorTile';
import type { MapStyle } from 'layerchart/utils/mapStyle';
import type { ElevationEncoding, Tile } from '../../utils/tiles.js';

/**
 * Elevation tiles to raise a `GeoTile` into terrain: a second tile service beside its imagery,
 * with its own encoding and zoom limit
 */
export type GeoTileElevation = {
  /**
   * The elevation tiles' URLs (ex. AWS's open terrain tiles): an XYZ template, a TileJSON URL,
   * or a function of a tile's column, row, and zoom returning one
   */
  url?: TileUrl;
  /**
   * Load each elevation tile's bytes yourself, in place of fetching `url` (ex. from a PMTiles
   * archive, or with an auth header), as `GeoTile`'s own `load` does its imagery's
   */
  load?: TileLoad;
  /**
   * How the tiles pack meters into their colors: `'terrarium'` (ex. AWS, Mapterhorn) or
   * `'mapbox'` (Terrain-RGB).
   *
   * @default 'terrarium'
   */
  encoding?: ElevationEncoding;
  /** The deepest zoom the tiles go to: deeper ones use part of an ancestor's (as `maxZoom`) */
  maxZoom?: number;
  /** Who to credit for them in the chart's `Attribution`, as `GeoTile`'s own `attribution` */
  attribution?: AttributionCredits;
};

/**
 * The core `GeoTile`'s props (in its order, as it describes them), then those of a `WebGL`
 * layer's own (`maxZoom`, `elevation`, `segments`, ...)
 */
export type GeoTileProps = {
  /**
   * The tiles' image URLs, as the core `GeoTile` takes them: an XYZ template (ex.
   * `https://tile.openstreetmap.org/{z}/{x}/{y}.png`), a TileJSON URL (its `maxzoom` the
   * default `maxZoom`), or a function of a tile's column, row, and zoom returning one.  With a
   * `style`, its vector source's unless given.
   */
  url?: TileUrl;
  /**
   * Load each tile's bytes yourself, in place of fetching `url` (ex. from a PMTiles archive), as
   * the core `GeoTile` does
   */
  load?: TileLoad;
  /**
   * A MapLibre style (or its URL), as the core `GeoTile` draws it: its areas and lines drawn onto
   * each tile's image (at the tile's zoom), its names as `GeoTileLabels`, and in a 3D `view` on a
   * flat map, its `fill-extrusion` layers stood up (through the chart's `z` scale, as meters)
   */
  style?: string | MapStyle;
  /**
   * What the tiles are: `'image'` (ex. PNG), `'mvt'` (Mapbox Vector Tiles, drawn with
   * `GeoTileLayer` children, or a default look without them), or a function decoding another
   * vector format's bytes into layers.  In a `WebGL` scene, vector tiles are drawn onto each
   * tile's image, as sharp past the service's `maxZoom`.
   *
   * @default 'image' (`'mvt'` with a `style`)
   */
  format?: 'image' | 'mvt' | VectorTileDecode;
  /**
   * With a vector `format`, a color filling each tile beneath its layers (ex.
   * `var(--color-surface-100)`), as a style's `background` layer does.  Without one, the map shows
   * through where no layer draws; over `elevation` terrain, it defaults to the `style`'s
   * background, else `var(--color-surface-100)`, so the ground is solid.
   */
  background?: string;
  /**
   * Zoom levels to add to (or take from) the one picked for the view, for sharper (or fewer)
   * tiles.
   *
   * @default 0
   */
  zoomDelta?: number;
  /**
   * In a 3D view, cameras where the view's about to be (ex. one riding along a route, a moment
   * further along it): the tiles they'd see load beforehand, in turns those in view don't want, so
   * they're there to draw as the view gets to them rather than coming in late.  Not drawn
   * themselves.  Moved in place, they're looked through again as the view's camera moves.
   */
  ahead?: Camera | Camera[] | null;
  /**
   * Who to credit for the tiles in the chart's `Attribution`: credits to list, or a string (text, or
   * HTML with links, as services give it).  With a TileJSON `url` or a `style`, what it says to
   * unless given.
   */
  attribution?: AttributionCredits;
  /**
   * Pixels across a tile, for picking the zoom.
   *
   * @default 256 (512 with a `style`, as its zooms are)
   */
  tileSize?: number;
  /**
   * Load each image anew rather than from those loaded before.
   *
   * @default false
   */
  disableCache?: boolean;
  /**
   * Props for the `Group` the tiles are drawn in (ex. `{ opacity: 0.5 }`, or `x` / `y` to move
   * them)
   */
  group?: Partial<GroupProps>;
  /**
   * Outline each tile, labeled with its zoom / column / row.
   *
   * @default false
   */
  debug?: boolean;
  /**
   * Draw in place of the image tiles, given those covering the view (each `[x, y, z]`) and the
   * map's zoom (for `tileSize`): none of their images load.  With a vector `format`, the layers
   * to draw them with (ex. `GeoTileLayer`s).
   */
  children?: Snippet<[{ tiles: Tile[]; zoom: number }]>;

  /**
   * The deepest zoom the image tiles go to: deeper tiles show part of their ancestor's image,
   * enlarged (ex. imagery that stops at zoom 12 under terrain that doesn't).  With a TileJSON
   * `url`, its `maxzoom` unless given.
   */
  maxZoom?: number;
  /**
   * Raise the tiles into terrain from elevation tiles: their `url`, `encoding`, and `maxZoom`,
   * their meters run through the chart's `z` scale
   */
  elevation?: GeoTileElevation;
  /**
   * Points across each tile's mesh: more follow terrain (or a projection's curves) more closely.
   *
   * @default 64 with `elevation`, else 16
   */
  segments?: number;
  /** The opacity of the tiles. (0 to 1) @default 1 */
  opacity?: number;
  /**
   * Show the tooltip for the longitude / latitude the pointer is over (with the chart's
   * `tooltipContext`), and its elevation.
   *
   * @default false
   */
  tooltip?: boolean;
  /** The tiles drawn, as `[x, y, z]`, when they change */
  onTilesChange?: (tiles: Tile[]) => void;
  /**
   * Called once everything in view is loaded and drawn (its tiles and their `elevation`, and with a
   * `style`, its names and icons), and again each time the view or its size changes, once it
   * settles.  What couldn't be loaded doesn't hold it up: its `errors` say why, and are empty when
   * all was.
   */
  onIdle?: (idle: GeoTileIdle) => void;
};
