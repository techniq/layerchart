import { UniformsLib, UniformsUtils } from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import type { ResolvedColor } from './color.js';
import { patchShader } from './shader.js';

/**
 * Darken lines where a `Light`'s shadows fall on them, as the flat face they outline (ex. a roof):
 * by how much of the light on it is left there, so in the light they keep their own color.  Lines
 * aren't lit otherwise.  For an object that takes shadows (`receiveShadow`).
 */
export function shadowLines(material: LineMaterial) {
  if (material.lights) return;
  material.lights = true;
  Object.assign(material.uniforms, UniformsUtils.clone(UniformsLib.lights));
  patchShader(material, 'line-shadows', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `#include <shadowmap_pars_vertex>
        varying vec3 vLcUp;
        void main() {
          vLcUp = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));`
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec4 lcWorld = modelMatrix * vec4(position.y < 0.5 ? instanceStart : instanceEnd, 1.0);
          vec3 lcAway;
          #pragma unroll_loop_start
          for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
            // Towards the light a little (and up), clear of the shape it outlines
            lcAway = normalize(vec3(
              directionalShadowMatrix[ i ][0].z,
              directionalShadowMatrix[ i ][1].z,
              directionalShadowMatrix[ i ][2].z
            ));
            vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * (lcWorld + vec4(
              (vec3(0.0, 1.0, 0.0) - lcAway) * directionalLightShadows[ i ].shadowNormalBias, 0.0
            ));
          }
          #pragma unroll_loop_end
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `#include <packing>
        #include <lights_pars_begin>
        #include <shadowmap_pars_fragment>
        varying vec3 vLcUp;
        void main() {`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          // The light on a face turned up, and what's left of it in the shadows
          vec3 lcLight = ambientLightColor + 1e-6;
          vec3 lcLeft = lcLight;
          vec3 lcFrom;
          #pragma unroll_loop_start
          for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
            lcFrom = directionalLights[ i ].color *
              max(dot(normalize(vLcUp), directionalLights[ i ].direction), 0.0);
            lcLight += lcFrom;
            #if UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS
              if (receiveShadow) lcFrom *= getShadow(
                directionalShadowMap[ i ],
                directionalLightShadows[ i ].shadowMapSize,
                directionalLightShadows[ i ].shadowIntensity,
                directionalLightShadows[ i ].shadowBias,
                directionalLightShadows[ i ].shadowRadius,
                vDirectionalShadowCoord[ i ]
              );
            #endif
            lcLeft += lcFrom;
          }
          #pragma unroll_loop_end
          diffuseColor.rgb *= lcLeft / lcLight;
        #endif`
      );
  });
  material.needsUpdate = true;
}

/**
 * Line segments drawn a number of screen pixels wide at any depth, as an SVG stroke is (a plain
 * line is always one pixel wide, whatever width it's given): ex. a mark's contour or grid lines
 */
export function createSegments() {
  const material = new LineMaterial({ transparent: true, depthWrite: false });
  const object = new LineSegments2(new LineSegmentsGeometry(), material);
  object.visible = false;
  return {
    object,
    /**
     * Draw these segments, each a pair of points, as `[x, y, z, x, y, z, ...]` in the scene, in
     * each point's own color (`[r, g, b, ...]`, linear, under their `style` color) when given
     */
    set(segments: ArrayLike<number>, colors?: ArrayLike<number>) {
      object.geometry.dispose();
      object.geometry = new LineSegmentsGeometry();
      object.visible = segments.length >= 6;
      if (object.visible) object.geometry.setPositions(segments as number[]);
      if (object.visible && colors) object.geometry.setColors(colors as number[]);
      if (material.vertexColors !== !!colors) {
        material.vertexColors = !!colors;
        material.needsUpdate = true;
      }
    },
    /** Their color (and its alpha) and width in pixels */
    style(color: ResolvedColor | null, width: number) {
      if (color) {
        material.color.copy(color.color);
        material.opacity = color.opacity;
      }
      material.linewidth = width;
    },
    dispose() {
      object.geometry.dispose();
      material.dispose();
    },
  };
}
