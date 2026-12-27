import { TileSource, tileLoadUrl } from 'layerchart/utils/tile.svelte';
import { loadError } from 'layerchart/utils/tileIdle.svelte';

import {
  ancestor,
  loadElevationTile,
  peekElevationTile,
  type ElevationTile,
  type Tile,
} from '../../../utils/tiles.js';
import type { GeoTileProps } from '../GeoTile.shared.svelte.js';
import { elevationRange } from './entry.js';

/** Where a `GeoTile`'s terrain comes from: its `elevation`'s tiles, and which of them each tile's is in */
export class TileElevation {
  readonly #props: () => GeoTileProps['elevation'];
  readonly #segments: () => number | undefined;
  readonly #source: TileSource;

  constructor(props: () => GeoTileProps['elevation'], segments: () => number | undefined) {
    this.#props = props;
    this.#segments = segments;
    this.#source = new TileSource(() => props()?.url);
  }

  /** The tiles' URLs, `undefined` without any (or till their TileJSON arrives) */
  readonly url = $derived.by(() => {
    const load = this.#props()?.load;
    return load ? tileLoadUrl(load) : this.#source.url;
  });
  readonly #encoding = $derived.by(() => this.#props()?.encoding ?? 'terrarium');
  /** The deepest zoom there are tiles of */
  readonly maxZoom = $derived.by(() => this.#props()?.maxZoom ?? this.#source.maxZoom ?? Infinity);
  /** Who to credit for them */
  readonly attribution = $derived.by(() => this.#props()?.attribution ?? this.#source.attribution);
  /**
   * How many zooms up from a tile its elevation comes from: an elevation tile's 256 pixels across
   * cover as many tiles as leaves a pixel for each of a tile's `segments` (two zooms up for 64).
   * Its own would be sampled every few pixels, and 16 times as many to load, decode and keep
   */
  readonly #levels = $derived.by(() =>
    Math.max(0, Math.round(Math.log2(256 / (this.#segments() ?? 64))))
  );

  /**
   * The deepest zoom a tile's elevation comes from: `#levels` up, though no coarser than
   * zoom 11 unless the tile is itself.  Services' coarser elevation tiles are resampled with
   * artifacts (ex. AWS's, spikes 2km above a lake), which tiles drawn up close would show.
   */
  zoomOf(tile: Tile) {
    return Math.max(
      0,
      Math.min(this.maxZoom, Math.max(tile[2] - this.#levels, Math.min(tile[2], 11)))
    );
  }

  /** The part of an elevation tile a tile's terrain comes from */
  partOf(tile: Tile) {
    return ancestor(tile, this.zoomOf(tile));
  }

  /** The URL of the elevation tile a tile's terrain comes from: `null` without any */
  keyOf(tile: Tile) {
    return this.url ? this.url(...this.partOf(tile).tile) : null;
  }

  /** Load the elevation tile at a URL */
  load(key: string) {
    const promise = loadElevationTile(key, this.#encoding);
    promise.then(
      () => this.#failed.delete(key),
      (error) => this.#failed.set(key, loadError(error, `elevation tile ${key}`))
    );
    return promise;
  }

  /** Those that couldn't be loaded, and why */
  readonly #failed = new Map<string, Error>();
  /** Whether their TileJSON is still loading */
  get busy() {
    return this.#source.busy;
  }
  /** Why any of `tiles`' couldn't be loaded */
  errorsOf(tiles: Tile[]) {
    const failed = tiles.flatMap((tile) => this.#failed.get(this.keyOf(tile) ?? '') ?? []);
    return [...this.#source.errors, ...failed];
  }

  /** An elevation tile, if it's loaded already */
  peek(tile: Tile) {
    return this.url && peekElevationTile(this.url(...tile), this.#encoding);
  }

  /** Tiles' elevations' ranges, by what each was read from */
  readonly #ranges = new WeakMap<ElevationTile, Map<string, [number, number]>>();
  /**
   * The lowest and highest a tile's terrain reaches, as the nearest elevation loaded (its own, or
   * up to 6 zooms up) has it, and somewhat more for what a coarser one smooths over: `null` with
   * none
   */
  knownRange(tile: Tile): [number, number] | null {
    if (!this.url) return null;
    const top = this.zoomOf(tile);
    for (let z = top; z >= Math.max(0, top - 6); z--) {
      const part = ancestor(tile, z);
      const data = this.peek(part.tile);
      if (!data) continue;
      let known = this.#ranges.get(data);
      if (!known) this.#ranges.set(data, (known = new Map()));
      const key = tile.join('/');
      let range = known.get(key);
      if (!range) {
        const [low, high] = elevationRange(data, part);
        const more = (high - low) * 0.1 + 20;
        known.set(key, (range = [low - more, high + more]));
      }
      return range;
    }
    return null;
  }
}
