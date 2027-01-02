import {
  DoubleSide,
  FrontSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SRGBColorSpace,
  Texture,
  Vector4,
} from 'three';

import { patchShader } from '../../../utils/shader.js';
import type { TileImage, TileMaterial } from './entry.js';

/** Textures shared by tiles showing parts of one image, until none does */
export class TileTextures {
  readonly #textures = new Map<string, { texture: Texture; users: number }>();

  /** An image's texture, by its key, for one more to use */
  take(key: string, image: TileImage) {
    let entry = this.#textures.get(key);
    if (!entry) {
      const texture = new Texture(image);
      texture.colorSpace = SRGBColorSpace;
      texture.magFilter = LinearFilter;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      entry = { texture, users: 0 };
      this.#textures.set(key, entry);
    }
    entry.users++;
    return entry.texture;
  }

  /** An image's texture for one more to use, if there is one */
  share(key: string) {
    const entry = this.#textures.get(key);
    if (entry) entry.users++;
    return entry?.texture;
  }

  /** One fewer using an image's texture */
  release(key: string) {
    const entry = this.#textures.get(key);
    if (!entry || --entry.users > 0) return;
    entry.texture.dispose();
    this.#textures.delete(key);
  }
}

/**
 * Terrain taking marks laid onto it (see `SceneState.draped`): an image of them over its own,
 * placed by where on the ground each of its points is (`rect`, across and down), and shown
 * after it's lit, in their own colors.  And changing from what was drawn there before it (see
 * `TileTerrain`)
 */
function drapeable(material: TileMaterial) {
  const uniforms = {
    drapeMap: { value: null as Texture | null },
    drapeRect: { value: new Vector4(0, 0, 1, 1) },
    drapeOn: { value: 0 },
    // How far along it is, and which are changing: its heights, its image
    morph: { value: 1 },
    reshaped: { value: 0 },
    fromMap: { value: null as Texture | null },
    fromUv: { value: new Vector4(1, 1, 0, 0) },
    fromMapOn: { value: 0 },
  };
  material.userData.drape = uniforms;
  patchShader(material, 'geotile-drape', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec4 drapeRect;
        uniform float morph;
        uniform float reshaped;
        attribute float lcFromHeight;
        attribute vec3 lcFromNormal;
        varying vec2 vDrapeUv;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        if (reshaped > 0.5) objectNormal = mix(lcFromNormal, objectNormal, morph);`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (reshaped > 0.5) transformed.y = mix(lcFromHeight, transformed.y, morph);
        vDrapeUv = vec2(
          (position.x - drapeRect.x) / (drapeRect.z - drapeRect.x),
          (drapeRect.w - position.z) / (drapeRect.w - drapeRect.y)
        );`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D drapeMap;
        uniform float drapeOn;
        uniform float morph;
        uniform sampler2D fromMap;
        uniform vec4 fromUv;
        uniform float fromMapOn;
        varying vec2 vDrapeUv;`
      )
      .replace(
        '#include <map_fragment>',
        `vec4 image = texture2D(map, vMapUv);
        if (fromMapOn > 0.5)
          image = mix(texture2D(fromMap, vMapUv * fromUv.xy + fromUv.zw), image, morph);
        diffuseColor *= image;`
      )
      .replace(
        '#include <opaque_fragment>',
        `if (drapeOn > 0.5) {
          vec4 drape = texture2D(drapeMap, vDrapeUv);
          outgoingLight = outgoingLight * (1.0 - drape.a) + drape.rgb;
        }
        #include <opaque_fragment>`
      );
  });
}

/** How many are kept of each kind */
const materialsKept = 256;

/**
 * Tiles' materials, those of tiles gone kept (by kind) to draw new ones with: tiles come and go by
 * the hundred as the camera moves, and each new material has its program looked up (or made again,
 * once the last using it is gone)
 */
export class TileMaterials {
  readonly #gone = new Map<string, TileMaterial[]>();

  /**
   * One for a tile: lit or not, and terrain taking marks laid onto it (and changing from the ground
   * before it) or not
   */
  take(lit: boolean, drape: boolean, opacity: number): TileMaterial {
    const material = this.#gone.get(`${lit} ${drape}`)?.pop();
    if (material) {
      material.opacity = opacity;
      const uniforms = material.userData.drape;
      if (uniforms) {
        uniforms.drapeOn.value = 0;
        uniforms.drapeMap.value = null;
        uniforms.morph.value = 1;
        uniforms.reshaped.value = 0;
        uniforms.fromMapOn.value = 0;
        uniforms.fromMap.value = null;
      }
      return material;
    }
    // Terrain only from above: from beneath, a slope past a tile's edge would show under it, in the
    // place of its skirt
    const side = drape ? FrontSide : DoubleSide;
    const options = { side, shadowSide: DoubleSide, transparent: true, opacity };
    const made = lit
      ? new MeshLambertMaterial(options)
      : // Just behind the floor at its height, for a `Light`'s shadows there to show over it
        new MeshBasicMaterial({
          ...options,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
    made.userData.kind = `${lit} ${drape}`;
    if (drape) drapeable(made);
    return made;
  }

  /** Keep a tile's, gone, for another */
  release(material: TileMaterial) {
    material.map = null;
    const kind = material.userData.kind as string;
    let kept = this.#gone.get(kind);
    if (!kept) this.#gone.set(kind, (kept = []));
    if (kept.length < materialsKept) kept.push(material);
    else material.dispose();
  }

  dispose() {
    for (const kept of this.#gone.values()) for (const material of kept) material.dispose();
    this.#gone.clear();
  }
}
