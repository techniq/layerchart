import {
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Vector4,
  type Camera,
  type WebGLRenderer,
} from 'three';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

/** How a segment's end is drawn, as `setLineCaps` takes it */
export const LINE_CAP = { round: 0, butt: 1, square: 2 };

/**
 * Let a new line material end its segments as `setLineCaps` says, rather than all rounded.  Its
 * lines must all have them.  (Dashed, three.js draws every end flat already.)
 */
export function useLineCaps(material: LineMaterial) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        'attribute float instanceCapStart;\nattribute float instanceCapEnd;\nvoid main() {'
      )
      .replace(
        '// adjust for linewidth',
        `// Past its end by nothing (flat), or up to the corners it'd be rounded within (square)
        if ( position.y < 0.0 || position.y > 1.0 ) {
          float lcCap = position.y < 0.0 ? instanceCapStart : instanceCapEnd;
          if ( lcCap == 1.0 ) offset -= position.y < 0.0 ? - dir : dir;
          if ( lcCap > 0.0 ) vUv.y = sign( vUv.y );
        }
        // adjust for linewidth`
      );
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-lc-line-caps`;
}

/** How each segment starts and ends (2 `LINE_CAP`s a segment), for a material `useLineCaps` patched */
export function setLineCaps(geometry: LineSegmentsGeometry, caps: Float32Array) {
  const buffer = new InstancedInterleavedBuffer(caps, 2, 1);
  geometry.setAttribute('instanceCapStart', new InterleavedBufferAttribute(buffer, 1, 0));
  geometry.setAttribute('instanceCapEnd', new InterleavedBufferAttribute(buffer, 1, 1));
}

/** How far along its line each segment starts and ends (2 a segment), for its dashes */
export function setLineDistances(geometry: LineSegmentsGeometry, distances: Float32Array) {
  const buffer = new InstancedInterleavedBuffer(distances, 2, 1);
  geometry.setAttribute('instanceDistanceStart', new InterleavedBufferAttribute(buffer, 1, 0));
  geometry.setAttribute('instanceDistanceEnd', new InterleavedBufferAttribute(buffer, 1, 1));
}

/**
 * How deep the plane lines lie in is at a pixel drawn (see `useLinePlane`), shared by those in it: by
 * how far across and up it is, and how much it changes in a pixel (negative when it's seen edge on)
 */
export type LinePlane = { value: Vector4 };

const inverse = new Matrix4();
const viewport = new Vector4();

/** Find how deep the plane `y = 0` of what `matrixWorld` places is, as `renderer` draws `camera` */
export function setLinePlane(
  { value }: LinePlane,
  matrixWorld: Matrix4,
  camera: Camera,
  renderer: WebGLRenderer
) {
  inverse
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(matrixWorld)
    .invert();
  // Its points on screen `(x, y, z)`, each from -1 to 1, are those with `y = 0` taken back: `z` by
  // `x` and `y`
  const e = inverse.elements;
  const [zx, zy, z] = [-e[1] / e[9], -e[5] / e[9], -e[13] / e[9]];
  // From pixels, and to a depth from 0 to 1
  renderer.getCurrentViewport(viewport);
  const [across, up] = [zx / viewport.z, zy / viewport.w];
  const from = (z - zx - zy + 1) / 2 - across * viewport.x - up * viewport.y;
  const change = Math.abs(across) + Math.abs(up);
  if (Number.isFinite(from) && change < 0.1) value.set(across, up, from, change);
  else value.set(0, 0, 0, -1);
}

/**
 * Let a new line material draw its lines as lying in a `plane` (as `setLinePlane` last found it),
 * just over it and lines there of a lower `order`.  Facing the camera, they're otherwise as deep all
 * across their width as their middles are, so on ground slanting away, a line bending nearer covers
 * those drawn over it (ex. a road's outline, its fill).  Worked out a pixel at a time, it's exactly
 * as deep for them all, however little apart they're kept.
 */
export function useLinePlane(material: LineMaterial, plane: LinePlane, order: number) {
  const before = material.onBeforeCompile;
  // In steps of a 24 bit depth buffer: room for how it rounds the plane itself, then 4 each
  const over = { value: (32 + 4 * order) / 2 ** 24 };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.lcPlane = plane;
    shader.uniforms.lcOver = over;
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `uniform vec4 lcPlane;
      uniform float lcOver;
      void main() {
        float lcDepth = lcPlane.w < 0.0
          ? gl_FragCoord.z
          : dot( lcPlane.xy, gl_FragCoord.xy ) + lcPlane.z - lcPlane.w;
        gl_FragDepth = lcDepth - lcOver;`
    );
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-lc-line-plane`;
}
