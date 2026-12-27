import { BufferAttribute, MathUtils } from 'three';

import { arrangeGround, cutGround, drawnGround, type DrawnGround } from '../../../utils/ground.js';
import type { Tile } from '../../../utils/tiles.js';
import type { AncestorPart, Entry } from './entry.js';
import { gridNormals } from './geometry.js';
import type { TileMap } from './TileMap.svelte.js';
import type { TileTextures } from './TileMaterials.js';

type Shown = DrawnGround & { imageKey: string; imagePart: AncestorPart };

/** How long the ground takes to change from one tile's to another's */
const morphDuration = 300;

/**
 * Shows each spot of the terrain from one tile, the sharpest there, those showing anew changing from
 * what was drawn there before
 */
export class TileTerrain {
  readonly #map: TileMap;
  readonly #entries: Map<string, Entry>;
  readonly #textures: TileTextures;
  /** Whether the tiles are to be arranged before the next frame */
  #arranging = false;
  /** The ground drawn as last arranged: its tiles' heights, and images (kept for those after) */
  #shown: Shown[] = [];
  /** The next frame of those changing */
  #frame = 0;

  constructor(map: TileMap, entries: Map<string, Entry>, textures: TileTextures) {
    this.#map = map;
    this.#entries = entries;
    this.#textures = textures;
  }

  /** Arrange the tiles before the next frame, one having come, gone or changed */
  arrange() {
    if (this.#arranging) return;
    this.#arranging = true;
    queueMicrotask(() => {
      this.#arranging = false;
      this.#arrange();
    });
  }

  /**
   * Show each spot of the terrain from one tile, the sharpest there: others over the
   * same ground hidden, or that part of them left out.  And those showing now where another did
   * change from it, rather than all at once (see `#morphFrom`)
   */
  #arrange() {
    const terrain: { tile: Tile; order: number; entry: Entry }[] = [];
    for (const entry of this.#entries.values()) {
      if (!entry.mesh || !entry.elevation || entry.backdrop) continue;
      const back = entry.stale || !entry.loaded;
      const order = back ? 2 * entry.imagePart.tile[2] + (entry.stale ? 1 : 0) : 255;
      terrain.push({ tile: entry.tile, order, entry });
    }
    const now = performance.now();
    const before = drawnGround(this.#shown, now);
    const next: Shown[] = [];
    for (const [{ entry }, holes] of arrangeGround(terrain)) {
      const mesh = entry.mesh!;
      const revealed = holes && (entry.fresh || !mesh.visible);
      mesh.visible = !!holes;
      if (!holes) continue;
      const { userData } = mesh.geometry;
      const cut = holes.map((hole) => hole.join('/')).join(' ');
      if (cut !== (userData.cut ?? '')) {
        userData.cut = cut;
        const index = holes.length
          ? cutGround(userData.whole, userData.n, entry.tile, holes)
          : userData.whole;
        mesh.geometry.setIndex(new BufferAttribute(index, 1));
      }
      if (!entry.ground) continue;
      if (revealed) this.#morphFrom(entry, before, now);
      entry.fresh = false;
      next.push({
        tile: entry.tile,
        n: entry.ground.n,
        heights: entry.ground.heights,
        from: entry.morph?.heights
          ? { heights: entry.morph.heights, progress: entry.morph.progress }
          : null,
        imageKey: entry.imageKey,
        imagePart: entry.imagePart,
      });
      this.#textures.take(entry.imageKey, entry.image!);
    }
    for (const { imageKey } of this.#shown) this.#textures.release(imageKey);
    this.#shown = next;
    this.#map.scene.invalidate();
  }

  /**
   * Change a tile now showing from the ground drawn there before it: its heights (and how they're
   * lit), and where one tile's image covered it, its image.  Each opaque all along, unlike one
   * fading in over the other, whose peaks would show through
   */
  #morphFrom(entry: Entry, before: ReturnType<typeof drawnGround<Shown>>, now: number) {
    this.endMorph(entry);
    const uniforms = entry.mesh!.material.userData.drape;
    const { ground, tile } = entry;
    if (!this.#shown.length || !uniforms || !ground) return;
    const { n, heights, onGrid } = ground;
    const old = before.heightsOn(tile, n, heights);
    // As good as the same (under a third of a pixel, at the map's own scale)
    const least = 0.3 / Math.abs(this.#map.heightScale.k);
    const reshaped = old.some((height, i) => Math.abs(height - heights[i]) > least);
    const over = before.over(tile);
    const fromMap =
      over && over.imageKey !== entry.imageKey ? this.#textures.share(over.imageKey) : undefined;
    if (!reshaped && !fromMap) return;

    uniforms.reshaped.value = reshaped ? 1 : 0;
    if (reshaped) {
      const { geometry } = entry.mesh!;
      const position = geometry.getAttribute('position');
      const from = new Float32Array(position.array);
      const fromHeight = new Float32Array(position.count);
      for (let v = 0; v < position.count; v++) {
        const change = onGrid[v] < 0 ? 0 : old[onGrid[v]] - heights[onGrid[v]];
        fromHeight[v] = from[3 * v + 1] += change;
      }
      const normals = gridNormals(from, new Uint8Array(position.count).fill(1), onGrid, n);
      for (const part of [geometry, entry.skirt?.geometry]) {
        part?.setAttribute('lcFromHeight', new BufferAttribute(fromHeight, 1));
        part?.setAttribute('lcFromNormal', new BufferAttribute(normals, 3));
      }
    }
    if (over && fromMap) {
      // Where this tile is in that image, from where it is in its own
      const [x, y, z] = tile;
      const share = 2 ** (over.tile[2] - z);
      const size = share * over.imagePart.size;
      const u = over.imagePart.u0 + (x * share - over.tile[0]) * over.imagePart.size;
      const v = over.imagePart.v0 + (y * share - over.tile[1]) * over.imagePart.size;
      const own = entry.imagePart;
      const k = size / own.size;
      uniforms.fromMap.value = fromMap;
      // (An image's `v` runs up)
      uniforms.fromUv.value.set(k, k, u - own.u0 * k, 1 - v - k * (1 - own.v0));
      uniforms.fromMapOn.value = 1;
    }
    uniforms.morph.value = 0;
    entry.morph = {
      heights: reshaped ? old : null,
      imageKey: over && fromMap ? over.imageKey : null,
      progress: (at) =>
        MathUtils.smoothstep(MathUtils.clamp((at - now) / morphDuration, 0, 1), 0, 1),
    };
    if (!this.#frame) this.#frame = requestAnimationFrame(this.#morphOn);
  }

  #morphOn = (now: number) => {
    this.#frame = 0;
    let more = false;
    for (const entry of this.#entries.values()) {
      if (!entry.morph) continue;
      const t = entry.morph.progress(now);
      if (t < 1) {
        entry.mesh!.material.userData.drape.morph.value = t;
        more = true;
      } else this.endMorph(entry);
    }
    this.#map.scene.invalidate();
    if (more) this.#frame = requestAnimationFrame(this.#morphOn);
  };

  /** Leave a tile as it is once changed */
  endMorph(entry: Entry) {
    if (!entry.morph) return;
    const { imageKey } = entry.morph;
    entry.morph = null;
    const uniforms = entry.mesh!.material.userData.drape;
    uniforms.morph.value = 1;
    uniforms.reshaped.value = 0;
    uniforms.fromMapOn.value = 0;
    uniforms.fromMap.value = null;
    if (imageKey) this.#textures.release(imageKey);
  }

  dispose() {
    cancelAnimationFrame(this.#frame);
    for (const { imageKey } of this.#shown) this.#textures.release(imageKey);
    this.#shown = [];
  }
}
