import { createContext } from 'svelte';
import type { LabelCollisions } from '$lib/utils/labelCollisions.svelte.js';
import type { SiblingOrder } from '$lib/utils/siblingOrder.svelte.js';
import type { MapWarp } from '$lib/utils/mapWarp.js';
import type { VectorTileData } from '$lib/utils/vectorTile.js';

/** A loaded vector tile to draw, and where */
export type GeoTileDraw = {
  /** Its URL, and (when drawn in place of another tile) which part of it */
  key: string;
  /**
   * The tile it is, `[x, y, z]` (an ancestor, when drawn in place of a tile still loading), its
   * column past the world's edge where the map runs on around it
   */
  tile: [x: number, y: number, z: number];
  data: VectorTileData;
  /** The pixels it fills (of the chart's plot area, whole pixels so tiles meet without seams) */
  box: { x: number; y: number; width: number; height: number };
  /** The part of them across that's on the map: all, but where its edge cuts through the tile */
  shown: { x: number; width: number };
  /**
   * The part of the tile shown there, as shares of it across: its corner `[u, v]` and `size`
   * (all of it, or one of its corners while it stands in for a deeper tile still loading)
   */
  view: [u: number, v: number, size: number];
};

export type GeoTileContext = {
  /** The tiles loaded, and those standing in for tiles still loading */
  readonly draws: GeoTileDraw[];
  /** The map's zoom (for the `GeoTile`'s `tileSize`) */
  readonly zoom: number;
  /** Where the world is (its top left corner, and pixels across it), in the chart's plot area */
  readonly world: { x: number; y: number; size: number };
  /**
   * How far around the world (as a share of it) the map's center is from longitude 0: it shows half
   * a world either side of there
   */
  readonly turn: number;
  /** On a projection other than Web Mercator, what bends the tiles to it (they've no `box`, then) */
  readonly warp: MapWarp | null;
  /** Its `GeoTileLabels`' labels, kept from overlapping one another's */
  readonly collisions: LabelCollisions;
  /** What else it waits for to be idle (ex. labels' icons loading): whether each is, as it is now */
  readonly waits: Set<() => boolean>;
  /** Where its `GeoTileLabels` are declared, for the later ones' to be placed first */
  readonly order: SiblingOrder;
};

const [_getGeoTile, _setGeoTile, _hasGeoTile] = createContext<GeoTileContext>();

export function getGeoTileContext(): GeoTileContext | undefined {
  return _hasGeoTile() ? _getGeoTile() : undefined;
}

export function setGeoTileContext(context: GeoTileContext) {
  return _setGeoTile(context);
}
