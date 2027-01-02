/** Loading a tile's bytes: fetched, or from a `GeoTile`'s `load` */
import { loadScheme, tileLoaders } from './tile.svelte.js';

/** The `load` a key from `tileLoadUrl` is for, and the tile: `undefined` for a URL */
function tileLoadOf(url: string) {
  if (!url.startsWith(loadScheme)) return undefined;
  const [id, z, x, y] = url.slice(loadScheme.length).split('/');
  const load = tileLoaders.get(id);
  if (!load) throw new Error(`No tile load for ${url}`);
  return { load, x: Number(x), y: Number(y), z: Number(z) };
}

/**
 * A tile's bytes: from its `load` (for a key from `tileLoadUrl`), else fetched.  `null` where
 * there's no tile (ex. a `404`).
 */
export async function loadTileBytes(
  url: string,
  { signal }: { signal?: AbortSignal } = {}
): Promise<Uint8Array | null> {
  const loaded = tileLoadOf(url);
  if (loaded) {
    const { load, x, y, z } = loaded;
    const result = await load(x, y, z, { signal });
    if (result == null) return null;
    if (result instanceof Uint8Array) return result;
    if (result instanceof Blob) return new Uint8Array(await result.arrayBuffer());
    return new Uint8Array(result);
  }
  const response = await fetch(url, { signal });
  if (!response.ok) {
    if (response.status === 404 || response.status === 204) return null;
    throw new Error(`Unable to load tile ${url} (${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** A `load`ed tile's bytes as an image's `src`: an object URL, to revoke once loaded */
export async function loadedImageSrc(url: string) {
  const bytes = await loadTileBytes(url);
  if (!bytes) throw new Error(`No tile at ${url}`);
  const src = URL.createObjectURL(new Blob([bytes as BlobPart]));
  return { src, revoke: () => URL.revokeObjectURL(src) };
}
