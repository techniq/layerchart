import {
  Color,
  LinearMipmapLinearFilter,
  OrthographicCamera,
  SRGBColorSpace,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

import {
  drapeBoxes,
  drapeReaches,
  drapeSignature,
  groundPixel,
  groundTexture,
  groundView,
  setLineTile,
  tileCorners,
  widenLines,
  widestIn,
} from '../../../utils/drapes.js';
import type { Entry } from './entry.js';
import type { TileMap } from './TileMap.svelte.js';

/**
 * How much wider or narrower than they should be lines laid onto a tile may get as the camera
 * moves, before they're drawn into it again, and how many tiles are for it a frame
 */
const tolerance = 1.06;
const redrawn = 6;

/** Draws the marks laid onto the ground (see `SceneState.draped`) into the terrain's tiles */
export class TileDrapes {
  readonly #map: TileMap;
  readonly #entries: Map<string, Entry>;
  readonly #across: () => number;

  /** The marks drawn smoothed (multisampled), then copied into each tile's own image */
  #drawn: WebGLRenderTarget | null = null;
  readonly #camera = new OrthographicCamera();
  readonly #clear = new Color();
  readonly #viewport = new Vector4();
  /** The marks as last drawn (see `drapeSignature`), and where on the ground they are */
  #seen: string | null = null;
  #where: number[] = [];

  /** `across` is about how many pixels across a tile looks on screen */
  constructor(map: TileMap, entries: Map<string, Entry>, across: () => number) {
    this.#map = map;
    this.#entries = entries;
    this.#across = across;
    // From straight above, north up
    const camera = this.#camera;
    camera.up.set(0, 0, -1);
    camera.lookAt(0, -1, 0);
    camera.near = -1e7;
    camera.far = 1e7;
    camera.updateMatrixWorld();
  }

  /**
   * Draw the marks laid onto the ground into the tiles of terrain under them, seen from straight
   * above, as many pixels across each as the tile looks on screen (see `TilePicker`), so their
   * widths read in screen pixels as they would otherwise: wider the farther off, and the more the
   * ground slants away (see `widenLines`), so a line keeps its width all along.  Checked each frame, but
   * drawn into a tile only as the marks change, it's new or reshaped, or the camera's moved enough
   * for their widths to show it, a few tiles a frame
   */
  draw = (renderer: WebGLRenderer) => {
    const { scene, inMeters, heightScale } = this.#map;
    const entries = this.#entries;
    const camera = this.#camera;
    const content = scene.draped;
    let signature = '';
    let lineMaterials: ReturnType<typeof widenLines> = [];
    if (content.children.length) {
      lineMaterials = widenLines(content);
      content.updateMatrixWorld();
      signature = drapeSignature(content);
    }
    const changed = signature !== this.#seen;
    if (changed) {
      this.#seen = signature;
      this.#where = signature ? drapeBoxes(content) : [];
    }
    const across = this.#across();
    const pixels = Math.min(2048, Math.ceil(across * renderer.getPixelRatio()));
    const target = renderer.getRenderTarget();
    renderer.getViewport(this.#viewport);
    renderer.getClearColor(this.#clear);
    const clearAlpha = renderer.getClearAlpha();
    let drew = false;
    const blended: typeof lineMaterials = [];
    const viewed = lineMaterials.length && inMeters ? scene.camera : null;
    const view =
      viewed && groundView(viewed, scene, scene.root.position, heightScale, scene.targetDistance);
    // Those the camera's moved furthest for, first
    const outgrown = new Set<Entry>();
    if (view) {
      const by = new Map<Entry, number>();
      for (const entry of entries.values()) {
        const { drapeView: then, ground, mesh } = entry;
        // (Shaped anew, it's drawn again as it is)
        const box = mesh?.visible ? mesh.geometry.boundingBox : null;
        if (!entry.drape || !then || !ground || !box) continue;
        let most = 1;
        for (const [i, j] of tileCorners) {
          const { heights, n } = ground;
          const x = i ? box.max.x : box.min.x;
          const z = j ? box.max.z : box.min.z;
          const y = heights[j * n * (n + 1) + i * n];
          const was = groundPixel(then, x, y, z);
          groundPixel(view, x, y, z).forEach((width, k) => {
            most = Math.max(most, width / was[k], was[k] / width);
          });
        }
        if (most > tolerance) by.set(entry, most);
      }
      const sorted = [...by].sort((a, b) => b[1] - a[1]);
      for (const [entry] of sorted.slice(0, redrawn)) outgrown.add(entry);
      if (sorted.length > redrawn) scene.invalidate();
    }
    for (const entry of entries.values()) {
      const mesh = entry.mesh;
      const uniforms = mesh?.material.userData.drape;
      if (!mesh || !uniforms) continue;
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      // Drawn already, as the marks are now, over this ground: (re)attached to its material, which
      // may be new (ex. its mesh made again), with no need to draw it again
      const key = `${pixels} ${min.x} ${min.z} ${max.x} ${max.z}`;
      if (!changed && entry.drapeKey === key && !outgrown.has(entry)) {
        if (entry.drape) {
          uniforms.drapeRect.value.set(min.x, min.z, max.x, max.z);
          uniforms.drapeMap.value = entry.drape.texture;
        }
        uniforms.drapeOn.value = entry.drape ? 1 : 0;
        continue;
      }
      entry.drapeKey = key;
      // (A margin for the marks' widths, a few pixels past them)
      const pixel = (max.x - min.x) / across;
      const on = view && entry.ground && { ...entry.ground, min, max, pixel };
      const margin = 16 * pixel * (on ? Math.max(1, widestIn(view, on) / 4) : 1);
      const under =
        !entry.backdrop && drapeReaches(this.#where, min.x, min.z, max.x, max.z, margin);
      if (!under) {
        uniforms.drapeOn.value = 0;
        entry.drape?.dispose();
        entry.drape = null;
        continue;
      }
      if (entry.drape?.width !== pixels) {
        entry.drape?.dispose();
        // Mipmapped, and filtered along the ground as it slants away, so a thin line seen far off
        // or at a glancing angle stays whole rather than breaking into dashes
        entry.drape = new WebGLRenderTarget(pixels, pixels, {
          depthBuffer: false,
          generateMipmaps: true,
          minFilter: LinearMipmapLinearFilter,
          anisotropy: renderer.capabilities.getMaxAnisotropy(),
        });
        entry.drape.texture.colorSpace = SRGBColorSpace;
        renderer.initRenderTarget(entry.drape);
      }
      if (this.#drawn?.width !== pixels) {
        this.#drawn?.dispose();
        this.#drawn = new WebGLRenderTarget(pixels, pixels, { depthBuffer: false, samples: 4 });
        this.#drawn.texture.colorSpace = SRGBColorSpace;
      }
      if (!drew) {
        // Line widths in pixels of a tile `across` pixels on screen (`Line2` reads the viewport)
        renderer.setViewport(0, 0, across, across);
        renderer.setClearColor(0x000000, 0);
        // Blended, their edges being smoothed by how opaque they are
        for (const material of lineMaterials) {
          if (material.transparent || !view) continue;
          material.transparent = true;
          blended.push(material);
        }
        drew = true;
      }
      // Its ground filling the image, east to the right and north up
      camera.left = min.x;
      camera.right = max.x;
      camera.top = -min.z;
      camera.bottom = -max.z;
      camera.updateProjectionMatrix();
      entry.drapeView = on ? view : undefined;
      if (on && entry.drapeGround?.heights !== on.heights) {
        entry.drapeGround?.texture.dispose();
        const texture = groundTexture(on.heights, on.n, max.x - min.x, max.z - min.z);
        entry.drapeGround = { heights: on.heights, texture };
      }
      if (on) setLineTile(view, { ...on, texture: entry.drapeGround!.texture });
      else setLineTile();
      renderer.setRenderTarget(this.#drawn);
      renderer.clear(true, false, false);
      renderer.render(content, camera);
      renderer.copyTextureToTexture(this.#drawn!.texture, entry.drape.texture);
      uniforms.drapeRect.value.set(min.x, min.z, max.x, max.z);
      uniforms.drapeMap.value = entry.drape.texture;
      uniforms.drapeOn.value = 1;
    }
    if (drew) {
      setLineTile();
      for (const material of blended) material.transparent = false;
      renderer.setClearColor(this.#clear, clearAlpha);
      renderer.setViewport(this.#viewport);
      renderer.setRenderTarget(target);
    }
  };

  dispose() {
    this.#drawn?.dispose();
  }
}
