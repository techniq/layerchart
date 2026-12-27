/**
 * Web Mercator map tiles (`z` / `x` / `y`, as XYZ tile services serve them): which cover a view,
 * where they are on Earth, and loading their images and elevations, cached across the page.
 */
import { tileImageSrc } from 'layerchart/utils/tile.svelte';

/** A tile, as `[x, y, z]` */
export type Tile = [x: number, y: number, z: number];

/**
 * The tiles covering a `width` × `height` view of a Mercator projection with this `scale` (its
 * `scale()`, the world's radius in pixels) whose `[0, 0]` is at `center`, as `d3-tile` picks
 * them (and so the core `GeoTile`): at the zoom where a tile is nearest `tileSize` pixels,
 * plus `zoomDelta`.  Tiles off the world's edge are left out: `turn` worlds around from longitude 0's
 * (see `TileMap.turn`).
 */
export function tileCover({
  scale,
  center,
  width,
  height,
  tileSize = 256,
  zoomDelta = 0,
  turn = 0,
}: {
  scale: number;
  center: [number, number];
  width: number;
  height: number;
  tileSize?: number;
  zoomDelta?: number;
  turn?: number;
}): Tile[] {
  const world = scale * 2 * Math.PI;
  const z = Math.log2(world / tileSize);
  const z0 = Math.round(Math.max(z + zoomDelta, 0));
  // One tile's width in pixels at that zoom, and where the world's corner is
  const k = Math.pow(2, z - z0) * tileSize;
  const x = center[0] - world / 2;
  const y = center[1] - world / 2;
  const count = 1 << z0;
  const tiles: Tile[] = [];
  const ymin = Math.max(0, Math.floor(-y / k));
  const ymax = Math.min(count, Math.ceil((height - y) / k));
  const xmin = Math.max(Math.floor(turn * count + 1e-6), Math.floor(-x / k));
  const xmax = Math.min(Math.ceil((1 + turn) * count - 1e-6), Math.ceil((width - x) / k));
  for (let ty = ymin; ty < ymax; ty++)
    for (let tx = xmin; tx < xmax; tx++) tiles.push([tx, ty, z0]);
  return tiles;
}

/** The longitude at a (fractional) tile column `x` at zoom `z` */
export function tileLongitude(x: number, z: number) {
  return (x / 2 ** z) * 360 - 180;
}

/** Where a longitude / latitude is in Web Mercator, as shares of the world across and down */
export function mercatorWorld(longitude: number, latitude: number): [x: number, y: number] {
  const sin = Math.sin((latitude * Math.PI) / 180);
  return [(longitude + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

/** The latitude at a (fractional) tile row `y` at zoom `z` */
export function tileLatitude(y: number, z: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
}

/**
 * The tile at zoom `z` (no deeper than `maxZoom`) that `[x, y, z]` lies in, and where `[x, y, z]`
 * is within it: its corner `u0` / `v0` and size `size`, as shares of the ancestor across and down
 */
export function ancestor([x, y, z]: Tile, maxZoom: number) {
  const dz = Math.max(0, z - maxZoom);
  const n = 1 << dz;
  const tile: Tile = [x >> dz, y >> dz, z - dz];
  return { tile, u0: (x - tile[0] * n) / n, v0: (y - tile[1] * n) / n, size: 1 / n };
}

/** How elevation tiles pack meters into their colors */
export type ElevationEncoding = 'terrarium' | 'mapbox';

/** A tile's elevation in meters, row by row from its top left corner */
export type ElevationTile = { width: number; height: number; data: Float32Array };

/** Recently loaded tiles, kept (up to a limit) so panning back or remounting doesn't refetch */
class Cache<T> {
  #entries = new Map<string, Promise<T>>();
  /** What's arrived, to draw from at once (ex. an ancestor while a tile loads) */
  #arrived = new Map<string, T>();
  constructor(private limit: number) {}
  /** What's already arrived for `key`, if it has */
  peek(key: string): T | undefined {
    return this.#entries.has(key) ? this.#arrived.get(key) : undefined;
  }
  get(key: string, load: () => Promise<T>) {
    let entry = this.#entries.get(key);
    if (entry) {
      // Most recently used last
      this.#entries.delete(key);
    } else {
      entry = load();
      entry.then(
        (value) => this.#arrived.set(key, value),
        // A failure is forgotten, so it's tried again later
        () => this.#entries.delete(key)
      );
    }
    this.#entries.set(key, entry);
    while (this.#entries.size > this.limit) {
      const oldest = this.#entries.keys().next().value!;
      this.#entries.delete(oldest);
      this.#arrived.delete(oldest);
    }
    return entry;
  }
}

const images = new Cache<HTMLImageElement>(512);
const elevations = new Cache<ElevationTile>(256);

/** A tile's image, cached unless `cache` is false */
export function loadTileImage(url: string, { cache = true } = {}): Promise<HTMLImageElement> {
  const load = () =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onerror = reject;
      // Its URL, or its `load`ed bytes
      tileImageSrc(url).then(({ src, revoke }) => {
        image.onload = () => {
          revoke?.();
          resolve(image);
        };
        image.src = src;
      }, reject);
    });
  return cache ? images.get(url, load) : load();
}

/** A tile's image if it's already loaded (and cached) */
export function peekTileImage(url: string) {
  return images.peek(url);
}

/** A tile's elevation if it's already loaded (and cached) */
export function peekElevationTile(url: string, encoding: ElevationEncoding = 'terrarium') {
  return elevations.peek(`${encoding} ${url}`);
}

/** A tile's elevation in meters, decoded from its colors, cached */
export function loadElevationTile(
  url: string,
  encoding: ElevationEncoding = 'terrarium'
): Promise<ElevationTile> {
  return elevations.get(`${encoding} ${url}`, async () => {
    // Its bytes (fetched, or `load`ed), decoded off the main thread
    const [{ loadTileBytes }, { decodeElevation }] = await Promise.all([
      import('layerchart/utils/tileLoad'),
      import('./elevationDecode.js'),
    ]);
    const bytes = await loadTileBytes(url);
    if (!bytes) throw new Error(`No elevation tile at ${url}`);
    return decodeElevation(bytes, encoding);
  });
}

/**
 * Elevation at `u` / `v` (shares across and down) of a tile, between its nearest four pixels.  Its
 * pixels' middles stop half a pixel short of its edges: from there the slope carries on to them, to
 * about where its neighbor's does from the other side, rather than leveling off
 */
export function sampleElevation({ width, height, data }: ElevationTile, u: number, v: number) {
  const x = Math.min(1, Math.max(0, u)) * width - 0.5;
  const y = Math.min(1, Math.max(0, v)) * height - 0.5;
  const i = Math.max(0, Math.min(width - 2, Math.floor(x)));
  const j = Math.max(0, Math.min(height - 2, Math.floor(y)));
  // The next pixel across and down, or the same one where there's only one
  const i1 = Math.min(i + 1, width - 1);
  const j1 = Math.min(j + 1, height - 1);
  const tx = x - i;
  const ty = y - j;
  const at = (a: number, b: number) => data[b * width + a];
  return (
    (at(i, j) * (1 - tx) + at(i1, j) * tx) * (1 - ty) +
    (at(i, j1) * (1 - tx) + at(i1, j1) * tx) * ty
  );
}

/** What of a projection `placesTilesWhole` reads */
type MapProjection = {
  (point: [number, number]): [number, number] | null;
  invert?: (point: [number, number]) => [number, number] | null;
  translate(): [number, number];
};

/**
 * Whether a projection places a tile's image as a whole, its parts where Web Mercator puts them
 * (scaled, turned and moved, as Web Mercator itself does, but not bent), around the map's middle
 */
export function placesTilesWhole(projection: MapProjection | undefined) {
  const invert = projection?.invert;
  const middle = invert?.(projection!.translate());
  if (!middle) return false;
  const [lon, lat] = middle;
  // Points about the middle, from Web Mercator (shares of the world across and down) to the chart
  const points = [
    [lon, lat],
    [lon + 4, lat],
    [lon, lat + 4],
    [lon + 4, lat + 4],
    [lon - 3, lat - 2],
  ].map(([longitude, latitude]) => ({
    world: mercatorWorld(longitude, Math.max(-80, Math.min(80, latitude))),
    chart: projection!([longitude, latitude]),
  }));
  if (points.some(({ chart }) => !chart || !chart.every(Number.isFinite))) return false;
  // Where the first three place the others, as Web Mercator would (as shares of them apart)
  const [a, b, c] = points;
  const ex = [b.chart![0] - a.chart![0], b.chart![1] - a.chart![1]];
  const ey = [c.chart![0] - a.chart![0], c.chart![1] - a.chart![1]];
  const du = [b.world[0] - a.world[0], c.world[0] - a.world[0]];
  const dv = [b.world[1] - a.world[1], c.world[1] - a.world[1]];
  const det = du[0] * dv[1] - du[1] * dv[0];
  const across = Math.hypot(...ex) + Math.hypot(...ey);
  if (!det || !across) return false;
  return points.slice(3).every(({ world, chart }) => {
    const wu = world[0] - a.world[0];
    const wv = world[1] - a.world[1];
    // Shares of the steps to b and to c
    const s = (wu * dv[1] - du[1] * wv) / det;
    const t = (du[0] * wv - wu * dv[0]) / det;
    const x = a.chart![0] + s * ex[0] + t * ey[0];
    const y = a.chart![1] + s * ex[1] + t * ey[1];
    return Math.hypot(x - chart![0], y - chart![1]) < across * 1e-4;
  });
}
