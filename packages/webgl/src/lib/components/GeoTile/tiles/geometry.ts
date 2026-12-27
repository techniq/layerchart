import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  MathUtils,
  type LineBasicMaterial,
} from 'three';

import { sampleElevation, tileLatitude, tileLongitude } from '../../../utils/tiles.js';
import type { Entry } from './entry.js';
import type { TileMap } from './TileMap.svelte.js';

export type TileGeometryOptions = {
  /** How many parts to divide the tile into, across and down */
  segments?: number;
  /** Whether it's lit though flat, so needs normals */
  lit: boolean;
  /** How far (in meters) the backdrop's terrain sinks beneath the other tiles' */
  sink: number;
};

/**
 * The grid of points across a tile, placed through the projection (or on the globe).  Built
 * straight into typed arrays: a tile's made again as it loads, and a 64 × 64 grid's thousands
 * of points add up across many
 */
export function tileGeometry(map: TileMap, entry: Entry, options: TileGeometryOptions) {
  const { scene, sphere, wholeTiles, inMeters } = map;
  const { segments, lit } = options;
  const [x, y, z] = entry.tile;
  // With elevation, a point for each of its pixels across the tile, up to 64: a tile past the
  // service's deepest zoom (ex. close to the camera) covers only a few of them, and a finer grid
  // would only add points along the same slopes
  const n =
    segments ??
    (entry.elevation
      ? 2 **
        MathUtils.clamp(
          Math.ceil(Math.log2(entry.elevation.part.size * entry.elevation.data.width)),
          2,
          6
        )
      : 16);
  const row = n + 1;
  const place = map.placer();
  const height = tileHeights(map, entry, options.sink);

  // The grid, then (with elevation) a skirt hanging below each edge, so neighbors' slightly
  // different edge heights don't open cracks between them
  // In the mesh's height units: meters (a twentieth of the tile's rise, and some), or pixels
  const skirt = !entry.elevation
    ? 0
    : inMeters
      ? (entry.elevation.range[1] - entry.elevation.range[0]) * 0.05 + 10
      : 4 * scene.unit + 2;
  // On a globe, the tiles along the top and bottom of the world reach on to the poles: Web
  // Mercator stops short of them (at about 85°), which would leave a hole at each.  The tile's
  // edge row of pixels is drawn on out to the pole, and its edge's heights level off to their
  // middle there.
  const north = !!sphere && y === 0;
  const south = !!sphere && y === (1 << z) - 1;
  const capRows = Math.max(2, Math.ceil(n / 8));
  const sides = skirt ? 4 - (north ? 1 : 0) - (south ? 1 : 0) : 0;
  const caps = (north ? 1 : 0) + (south ? 1 : 0);

  // Each side's skirt: its edge's points (copies of them, so lighting the edge doesn't take in
  // the skirt) over the same points dropped
  const count = row * row + caps * (capRows + 1) * row + sides * 2 * row;
  // (Placed in doubles, so normals found from them are as precise as before they're stored)
  const positions = new Float64Array(3 * count);
  const uvs = new Float32Array(2 * count);
  const valid = new Uint8Array(count);
  // Each point's on the grid (a skirt's its edge's), to light it as that
  const onGrid = new Int32Array(count);
  const index = new (count > 65535 ? Uint32Array : Uint16Array)(
    6 * (n * n + caps * capRows * n + sides * n)
  );
  let points = 0;
  let indices = 0;
  // The skirt's triangles, after the ground's (drawn apart from it, see `GeoTile`)
  let skirtFrom = 0;

  const { u0, v0, size } = entry.imagePart;
  // How far across it each column of points is: those past the map's edge brought back to it
  const [from, to] = map.shown(entry.tile);
  const across = (i: number) => Math.min(to, Math.max(from, i / n));
  const heightAt = new Float32Array(row * row);
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) heightAt[j * row + i] = height(across(i), j / n);

  // On a flat map placing tiles whole, a point's place across and down from the tile's corners'
  // (as the projection would place it, without projecting each)
  const corner = (i: number, j: number) =>
    place(tileLongitude(x + i, z), tileLatitude(y + j, z), 0);
  const corners = wholeTiles ? [corner(0, 0), corner(1, 0), corner(0, 1)] : null;
  const push = (px: number, up: number, py: number, u: number, v: number, grid: number) => {
    const o = points;
    positions[3 * o] = px;
    positions[3 * o + 1] = up;
    positions[3 * o + 2] = py;
    uvs[2 * o] = u;
    uvs[2 * o + 1] = v;
    onGrid[o] = grid;
    valid[o] = Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(up) ? 1 : 0;
    return points++;
  };
  const vertex = (i: number, j: number, drop = 0) => {
    const up = heightAt[j * row + i] - drop;
    const u = u0 + across(i) * size;
    const v = 1 - (v0 + (j / n) * size);
    if (corners) {
      const a = corners[0];
      const s = across(i);
      const t = j / n;
      return push(
        a[0] + s * (corners[1][0] - a[0]) + t * (corners[2][0] - a[0]),
        up,
        a[2] + s * (corners[1][2] - a[2]) + t * (corners[2][2] - a[2]),
        u,
        v,
        j * row + i
      );
    }
    const [px, pup, py] = place(tileLongitude(x + i / n, z), tileLatitude(y + j / n, z), up);
    return push(px, pup, py, u, v, j * row + i);
  };
  const quad = (a: number, b: number, c: number, d: number) => {
    if (!(valid[a] && valid[b] && valid[c] && valid[d])) return;
    index[indices++] = a;
    index[indices++] = c;
    index[indices++] = b;
    index[indices++] = b;
    index[indices++] = c;
    index[indices++] = d;
  };

  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) vertex(i, j);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * row + i;
      quad(a, a + 1, a + row, a + row + 1);
    }
  }

  const cap = (edge: number, pole: number) => {
    const edgeLatitude = tileLatitude(y + edge / n, z);
    let middle = 0;
    for (let i = 0; i <= n; i++) middle += heightAt[edge * row + i];
    middle /= row;
    const v = 1 - (v0 + (edge / n) * size);
    const start = points;
    for (let r = 0; r <= capRows; r++) {
      const t = r / capRows;
      const latitude = edgeLatitude + (pole - edgeLatitude) * t;
      for (let i = 0; i <= n; i++) {
        const [px, up, py] = place(
          tileLongitude(x + i / n, z),
          latitude,
          heightAt[edge * row + i] * (1 - t) + middle * t
        );
        push(px, up, py, u0 + (i / n) * size, v, -1);
      }
    }
    // Row by row from the edge, wound as the grid is (its northern row first)
    const at = (r: number, i: number) => start + r * row + i;
    for (let r = 0; r < capRows; r++) {
      const [above, below] = pole > 0 ? [r + 1, r] : [r, r + 1];
      for (let i = 0; i < n; i++)
        quad(at(above, i), at(above, i + 1), at(below, i), at(below, i + 1));
    }
  };
  if (north) cap(0, 90);
  if (south) cap(n, -90);

  skirtFrom = indices;
  if (skirt) {
    // Facing out from the tile, as its neighbors' cracks are seen into
    const side = (at: (k: number) => [number, number]) => {
      const top = points;
      for (let k = 0; k <= n; k++) vertex(...at(k));
      const bottom = points;
      for (let k = 0; k <= n; k++) {
        const [i, j] = at(k);
        vertex(i, j, skirt);
      }
      for (let k = 0; k < n; k++) quad(top + k + 1, top + k, bottom + k + 1, bottom + k);
    };
    // (Not along an edge reaching on to a pole)
    if (!north) side((k) => [k, 0]);
    side((k) => [n, k]);
    if (!south) side((k) => [n - k, n]);
    side((k) => [0, n - k]);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(new BufferAttribute(index.subarray(0, skirtFrom), 1));
  if (sphere) geometry.computeVertexNormals();
  else if (entry.elevation || lit) {
    geometry.setAttribute(
      'normal',
      new BufferAttribute(gridNormals(positions, valid, onGrid, n), 3)
    );
  }
  // (Only a flat map's, whose points are straight above each other: see `TileTerrain`)
  const drawn = entry.elevation && inMeters ? { n, heights: heightAt, onGrid } : undefined;
  geometry.userData.n = n;
  geometry.userData.whole = geometry.index!.array;
  if (indices === skirtFrom) return { geometry, skirt: null, ground: drawn };

  // The same points, by triangles of its own
  const below = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes))
    below.setAttribute(name, attribute);
  below.setIndex(new BufferAttribute(index.subarray(skirtFrom, indices), 1));
  if (sphere) {
    // Lit as the edge it hangs from (its own points are in no ground's triangle)
    const normal = geometry.getAttribute('normal');
    for (let v = 0; v < count; v++) {
      const o = onGrid[v];
      if (o >= 0 && o !== v) normal.setXYZ(v, normal.getX(o), normal.getY(o), normal.getZ(o));
    }
  }
  return { geometry, skirt: below, ground: drawn };
}

/**
 * A flat map's tile's grid's normals, as `computeVertexNormals` finds them (quicker, knowing the
 * grid): each point's the sum of its triangles' (those drawn), and a skirt's points' those of the
 * edge they hang from
 */
export function gridNormals(
  positions: ArrayLike<number>,
  valid: Uint8Array,
  onGrid: Int32Array,
  n: number
) {
  const row = n + 1;
  const grid = new Float64Array(3 * row * row);
  // A triangle's normal, `(c - b) × (a - b)` as three.js finds it, added to each of its points
  const face = (a: number, b: number, c: number) => {
    const ia = 3 * a;
    const ib = 3 * b;
    const ic = 3 * c;
    const ux = positions[ic] - positions[ib];
    const uy = positions[ic + 1] - positions[ib + 1];
    const uz = positions[ic + 2] - positions[ib + 2];
    const vx = positions[ia] - positions[ib];
    const vy = positions[ia + 1] - positions[ib + 1];
    const vz = positions[ia + 2] - positions[ib + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    grid[ia] += nx;
    grid[ia + 1] += ny;
    grid[ia + 2] += nz;
    grid[ib] += nx;
    grid[ib + 1] += ny;
    grid[ib + 2] += nz;
    grid[ic] += nx;
    grid[ic + 1] += ny;
    grid[ic + 2] += nz;
  };
  // Each quad's two triangles, as the grid's index winds them
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = a + row + 1;
      if (!(valid[a] && valid[b] && valid[c] && valid[d])) continue;
      face(a, c, b);
      face(b, c, d);
    }
  }
  const normals = new Float32Array(3 * onGrid.length);
  for (let v = 0; v < onGrid.length; v++) {
    const o = 3 * onGrid[v];
    const length = o < 0 ? 0 : Math.hypot(grid[o], grid[o + 1], grid[o + 2]);
    if (!(length > 0)) normals[3 * v + 1] = 1;
    else {
      normals[3 * v] = grid[o] / length;
      normals[3 * v + 1] = grid[o + 1] / length;
      normals[3 * v + 2] = grid[o + 2] / length;
    }
  }
  return normals;
}

/**
 * A tile's height (in pixels, out from the globe on one) at `u` / `v`, shares of it across and
 * down: its elevation through the `z` scale, else flat.  The backdrop's `sink` meters lower.
 */
export function tileHeights(map: TileMap, entry: Entry, sink = 0) {
  const { sphere } = map;
  const zScale = map.ctx.zScale;
  const zero = sphere ? Number(zScale(0)) : 0;
  const raw = map.inMeters;
  // The backdrop sunk a little, so its coarse terrain doesn't show through finer tiles over it
  // (higher in a valley, as it smooths it)
  const lower = entry.backdrop ? sink : 0;
  return (u: number, v: number) => {
    if (!entry.elevation) return 0;
    const { data, part } = entry.elevation;
    const meters = sampleElevation(data, part.u0 + u * part.size, part.v0 + v * part.size) - lower;
    return raw ? meters : Number(zScale(meters)) - zero;
  };
}

/** The tile's edge, following its terrain a little above it, for `debug` */
export function tileOutline(map: TileMap, entry: Entry, material: LineBasicMaterial) {
  const [x, y, z] = entry.tile;
  const place = map.placer();
  const height = tileHeights(map, entry);
  // A little above it, in the mesh's height units
  const lift = (2 * map.scene.unit) / (map.inMeters ? map.heightScale.k : 1);
  const steps = 16;
  // Around the edge: along the top, down the right, back along the bottom, up the left
  const edge: [number, number][] = [];
  for (let k = 0; k < steps; k++) edge.push([k / steps, 0]);
  for (let k = 0; k < steps; k++) edge.push([1, k / steps]);
  for (let k = 0; k < steps; k++) edge.push([1 - k / steps, 1]);
  for (let k = 0; k <= steps; k++) edge.push([0, 1 - k / steps]);
  const points: number[] = [];
  for (let k = 0; k < edge.length - 1; k++) {
    for (const [u, v] of [edge[k], edge[k + 1]]) {
      points.push(...place(tileLongitude(x + u, z), tileLatitude(y + v, z), height(u, v) + lift));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  return new LineSegments(geometry, material);
}
