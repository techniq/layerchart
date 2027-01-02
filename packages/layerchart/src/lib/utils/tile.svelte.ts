import type { GeoProjection } from 'd3-geo';

import { loadError } from './tileIdle.svelte.js';

/**
 * A tile service's tiles: an XYZ URL template (ex. `https://tile.openstreetmap.org/{z}/{x}/{y}.png`),
 * a TileJSON URL describing them (ex. `https://tiles.openfreemap.org/planet`), or a function of a
 * tile's column, row, and zoom returning its URL
 */
export type TileUrl = string | ((x: number, y: number, z: number) => string);

/**
 * Loads a tile's bytes in place of fetching a URL (ex. from a PMTiles archive), given its column,
 * row, and zoom: `null` (or nothing) where there's no tile
 */
export type TileLoad = (
  x: number,
  y: number,
  z: number,
  options: { signal?: AbortSignal }
) => Promise<ArrayBuffer | Uint8Array | Blob | null | undefined>;

/**
 * Whether a projection draws the world as Web Mercator does, as its tiles are: so they can be placed
 * whole, side by side, rather than bent
 */
export function placesTilesWhole(projection: GeoProjection) {
  const [yaw] = projection.rotate?.() ?? [0];
  const k = projection.scale();
  const from = projection([-yaw, 0]);
  if (!from) return false;
  return [
    [10, 40],
    [-20, -30],
  ].every(([across, latitude]) => {
    const to = projection([-yaw + across, latitude]);
    const radians = Math.PI / 180;
    const up = Math.log(Math.tan(Math.PI / 4 + (latitude * radians) / 2));
    return (
      !!to &&
      Math.hypot(to[0] - from[0] - k * across * radians, to[1] - from[1] + k * up) < k * 1e-4
    );
  });
}

/**
 * A tile's column within the world (`0` to `2 ** z`): around from one past its edge, as on a map
 * centered elsewhere than longitude 0 (ex. on the Pacific), whose columns run on past 180°
 */
export function wrapTileColumn(x: number, z: number) {
  const columns = 2 ** z;
  return x - Math.floor(x / columns) * columns;
}

/** Each `load` function, by the id in its tiles' keys */
export const tileLoaders = new Map<string, TileLoad>();
const loaderIds = new WeakMap<TileLoad, string>();
export const loadScheme = 'lc-tile-load:';

/**
 * A key for each tile `load` loads, standing in for its URL (in caches, and for the tile loaders
 * to call `load` by): `lc-tile-load:{id}/{z}/{x}/{y}`
 */
export function tileLoadUrl(load: TileLoad): (x: number, y: number, z: number) => string {
  let id = loaderIds.get(load);
  if (!id) {
    id = String(tileLoaders.size + 1);
    loaderIds.set(load, id);
    tileLoaders.set(id, load);
  }
  return (x, y, z) => `${loadScheme}${id}/${z}/${wrapTileColumn(x, z)}/${y}`;
}

/**
 * An image's `src` for a tile: its URL, or for a key from `tileLoadUrl`, its `load`ed bytes as an
 * object URL (to revoke once loaded), with what loads them (only for charts using `load`)
 */
export async function tileImageSrc(url: string): Promise<{ src: string; revoke?: () => void }> {
  return url.startsWith(loadScheme)
    ? (await import('./tileLoad.js')).loadedImageSrc(url)
    : { src: url };
}

/** The parts of a TileJSON document (https://github.com/mapbox/tilejson-spec) a tile layer uses */
export type TileJSON = {
  tiles: string[];
  minzoom?: number;
  maxzoom?: number;
  /** `'tms'` when rows count up from the bottom */
  scheme?: 'xyz' | 'tms';
  attribution?: string;
};

/** Whether a string is a TileJSON URL, rather than a template with `{z}` / `{x}` / `{y}` */
export function isTileJSONUrl(url: TileUrl | null | undefined): url is string {
  return typeof url === 'string' && !/\{-?[xyz]\}/.test(url);
}

/**
 * A function of a tile's column, row, and zoom returning its URL, from a template's `{z}`, `{x}`,
 * and `{y}` (or `{-y}`, rows counted from the bottom as TMS services do), or the function given
 */
export function tileUrl(url: TileUrl): (x: number, y: number, z: number) => string {
  if (typeof url === 'function') return url;
  return (x, y, z) =>
    url.replace(/\{(z|x|y|-y)\}/g, (_, key: string) =>
      String(key === 'z' ? z : key === 'x' ? x : key === 'y' ? y : 2 ** z - 1 - y)
    );
}

/**
 * A TileJSON's tile template as an absolute URL: one relative to the document (as the spec allows,
 * ex. `/tiles/{z}/{x}/{y}`) resolved against where the document is, its placeholders kept as they are
 */
export function resolveTemplate(template: string, documentUrl: string) {
  try {
    const base = new URL(documentUrl, globalThis.location?.href);
    const escaped = template.replace(/\{/g, '%7B').replace(/\}/g, '%7D');
    return new URL(escaped, base).href.replace(/%7B/g, '{').replace(/%7D/g, '}');
  } catch {
    return template;
  }
}

/** TileJSON documents by URL, fetched once across the page */
const tileJSONCache = new Map<string, Promise<TileJSON>>();

export function loadTileJSON(url: string): Promise<TileJSON> {
  let promise = tileJSONCache.get(url);
  if (!promise) {
    promise = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`Unable to load TileJSON ${url} (${response.status})`);
      return response.json();
    });
    // Tried again by the next to ask, rather than failing for good
    promise.catch(() => tileJSONCache.delete(url));
    tileJSONCache.set(url, promise);
  }
  return promise;
}

/**
 * A tile layer's `url` as a function of a tile's column, row, and zoom, reading a TileJSON URL's
 * document first (until then, `url` is `undefined`), with the deepest zoom it states
 */
export class TileSource {
  #url: () => TileUrl | null | undefined;
  #tileJSON = $state<{ url: string; data: TileJSON }>();
  /** The TileJSON document that couldn't be loaded last, and why */
  #failed: { url: string; error: Error } | null = null;

  constructor(url: () => TileUrl | null | undefined) {
    this.#url = url;
    $effect(() => {
      const source = this.#url();
      if (!isTileJSONUrl(source)) return;
      let current = true;
      loadTileJSON(source)
        .then((data) => {
          if (current) this.#tileJSON = { url: source, data };
        })
        .catch((e) => {
          console.warn(e);
          if (current) this.#failed = { url: source, error: loadError(e, `TileJSON ${source}`) };
        });
      return () => {
        current = false;
      };
    });
  }

  /** The TileJSON document, once loaded (for a TileJSON `url`) */
  get tileJSON() {
    const source = this.#url();
    return isTileJSONUrl(source) && this.#tileJSON?.url === source
      ? this.#tileJSON.data
      : undefined;
  }

  /** Whether its TileJSON document is still loading, or why it couldn't be (see `watchIdle`) */
  get busy() {
    const source = this.#url();
    return isTileJSONUrl(source) && !this.tileJSON && this.#failed?.url !== source;
  }
  get errors() {
    return this.#failed && this.#failed.url === this.#url() ? [this.#failed.error] : [];
  }

  readonly url = $derived.by(() => {
    const source = this.#url();
    if (!source) return undefined;
    // (Around the world, for a tile past its edge)
    const wrapped =
      (url: ReturnType<typeof tileUrl>): typeof url =>
      (x, y, z) =>
        url(wrapTileColumn(x, z), y, z);
    if (!isTileJSONUrl(source)) return wrapped(tileUrl(source));
    const data = this.tileJSON;
    if (!data?.tiles?.[0]) return undefined;
    const template = resolveTemplate(data.tiles[0], source);
    return wrapped(tileUrl(data.scheme === 'tms' ? template.replace('{y}', '{-y}') : template));
  });

  /** Who the TileJSON document says to credit, if any (as HTML) */
  get attribution() {
    return this.tileJSON?.attribution;
  }

  /** The deepest zoom the TileJSON document states, if any */
  get maxZoom() {
    return this.tileJSON?.maxzoom;
  }
}
