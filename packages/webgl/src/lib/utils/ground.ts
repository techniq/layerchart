import type { Tile } from './tiles.js';

/** A tile's key (a number, quicker to find than a string) */
export const tileKey = (x: number, y: number, z: number) => (z * 2 ** 24 + y) * 2 ** 24 + x;

/**
 * Which of the tiles drawn over the same ground shows where, the highest `order` winning (then the
 * deepest, then the last): each one's parts others show instead (`holes`, as tiles within it), or
 * `null` where it's hidden entirely.  Only over ground they share, so which is in front elsewhere
 * is left to their depth: a sharp hill behind a mountain still loading stays behind it.
 */
export function arrangeGround<T extends { tile: Tile; order: number }>(items: T[]) {
  const best = new Map<number, T>();
  const result = new Map<T, Tile[] | null>();
  const over = (a: T, b: T) =>
    a.order !== b.order
      ? a.order > b.order
      : a.tile[2] !== b.tile[2]
        ? a.tile[2] > b.tile[2]
        : true;
  for (const item of items) {
    const key = tileKey(...item.tile);
    const other = best.get(key);
    if (other && !over(item, other)) {
      result.set(item, null);
      continue;
    }
    if (other) result.set(other, null);
    best.set(key, item);
  }
  /** Those it's within, itself aside */
  const above = (item: T) => {
    const found: T[] = [];
    let [x, y, z] = item.tile;
    while (z > 0) {
      x >>= 1;
      y >>= 1;
      z--;
      const parent = best.get(tileKey(x, y, z));
      if (parent) found.push(parent);
    }
    return found;
  };
  for (const item of best.values()) {
    result.set(item, above(item).some((parent) => over(parent, item)) ? null : []);
  }
  for (const item of best.values()) {
    if (!result.get(item)) continue;
    for (const parent of above(item)) result.get(parent)?.push(item.tile);
  }
  return result;
}

/**
 * A tile's grid of `n` × `n` quads' triangles (6 indices each, from its first point on) without
 * those over `holes`.  One only partly over them (its quads coarser than they are) stays.
 */
export function cutGround(
  index: Uint16Array | Uint32Array,
  n: number,
  [x, y, z]: Tile,
  holes: Tile[]
) {
  const covered = new Float64Array(n * n);
  for (const [hx, hy, hz] of holes) {
    const size = n / 2 ** (hz - z);
    const left = (hx - x * 2 ** (hz - z)) * size;
    const top = (hy - y * 2 ** (hz - z)) * size;
    const share = Math.min(1, size) ** 2;
    for (let j = Math.floor(top); j < top + size; j++)
      for (let i = Math.floor(left); i < left + size; i++) covered[j * n + i] += share;
  }
  const row = n + 1;
  const kept = index.slice();
  let count = 0;
  for (let k = 0; k < index.length; k += 6) {
    const point = index[k];
    // (Past the grid, ex. a pole's cap: always kept)
    if (point < row * row) {
      const j = Math.floor(point / row);
      if (covered[j * n + (point - j * row)] > 1 - 1e-6) continue;
    }
    for (let o = 0; o < 6; o++) kept[count++] = index[k + o];
  }
  return kept.subarray(0, count);
}

/** A tile's ground as drawn: its heights on a grid of `n` × `n`, and where it's changing from */
export type DrawnGround = {
  tile: Tile;
  n: number;
  heights: Float32Array;
  /** The heights it's changing from, how far along by `now` */
  from?: { heights: Float32Array; progress: (now: number) => number } | null;
};

/** The ground drawn, to read its height (as it was at `now`) anywhere */
export function drawnGround<T extends DrawnGround>(tiles: T[], now: number) {
  const byKey = new Map(tiles.map((drawn) => [tileKey(...drawn.tile), drawn]));
  // Where several are, the deepest shows (see `arrangeGround`)
  const zooms = [...new Set(tiles.map(({ tile }) => tile[2]))].sort((a, b) => b - a);
  const progress = new Map(tiles.map((drawn) => [drawn, drawn.from?.progress(now) ?? 1]));

  /** The tile drawn over all of `tile` (it, or one it's within), if one is */
  function over([x, y, z]: Tile): T | null {
    for (const zoom of zooms) {
      if (zoom > z) continue;
      const drawn = byKey.get(tileKey(x >> (z - zoom), y >> (z - zoom), zoom));
      if (drawn) return drawn;
    }
    return null;
  }

  /** The ground's height at a spot of the world (as shares of it across and down) */
  function heightAt(wx: number, wy: number): number | null {
    for (const zoom of zooms) {
      const size = 2 ** zoom;
      const x = Math.floor(wx * size);
      const y = Math.floor(wy * size);
      const drawn = byKey.get(tileKey(x, y, zoom));
      if (!drawn) continue;
      const { n, heights, from } = drawn;
      const u = (wx * size - x) * n;
      const v = (wy * size - y) * n;
      const i = Math.min(n - 1, Math.floor(u));
      const j = Math.min(n - 1, Math.floor(v));
      const [tx, ty] = [u - i, v - j];
      const at = (h: Float32Array) => {
        const o = j * (n + 1) + i;
        return (
          (h[o] * (1 - tx) + h[o + 1] * tx) * (1 - ty) +
          (h[o + n + 1] * (1 - tx) + h[o + n + 2] * tx) * ty
        );
      };
      const t = progress.get(drawn)!;
      return t < 1 && from ? at(from.heights) * (1 - t) + at(heights) * t : at(heights);
    }
    return null;
  }

  /** The heights drawn now on another tile's grid of `n` × `n`, its own where none are */
  function heightsOn([x, y, z]: Tile, n: number, own: Float32Array) {
    const result = new Float32Array(own.length);
    const size = 2 ** z;
    // (Its far edges read just inside it, rather than from its neighbors)
    const inside = (k: number) => Math.min(k / n, 1 - 1e-6);
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const o = j * (n + 1) + i;
        result[o] = heightAt((x + inside(i)) / size, (y + inside(j)) / size) ?? own[o];
      }
    }
    return result;
  }

  return { over, heightAt, heightsOn };
}
