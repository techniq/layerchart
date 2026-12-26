import {
  Box3,
  DataTexture,
  FloatType,
  Matrix4,
  PerspectiveCamera,
  RGBAFormat,
  Vector3,
  Vector4,
  type BufferGeometry,
  type Camera,
  type Material,
  type Object3D,
} from 'three';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';

/** A number for each buffer, so one put in place of another reads as a change */
const bufferIds = new WeakMap<object, number>();
let nextBufferId = 0;
function bufferId(buffer: object) {
  let id = bufferIds.get(buffer);
  if (id == null) bufferIds.set(buffer, (id = ++nextBufferId));
  return id;
}

/**
 * What marks laid onto the ground look like, as a string that changes whenever their drawing
 * would: each one's place, visibility, buffers (and their versions) and material values.  Drawn
 * into the ground's images only as it changes, rather than every frame
 */
export function drapeSignature(content: Object3D) {
  const parts: (string | number | boolean)[] = [];
  content.traverse((object) => {
    if ((object as { isLight?: boolean }).isLight) return;
    parts.push('o', object.id, object.visible, ...object.matrixWorld.elements);
    const geometry = (object as { geometry?: BufferGeometry }).geometry;
    if (geometry) {
      const { drawRange } = geometry;
      parts.push(
        'g',
        geometry.id,
        drawRange.start,
        drawRange.count,
        (geometry as { instanceCount?: number }).instanceCount ?? ''
      );
      for (const name in geometry.attributes) {
        const attribute = geometry.attributes[name] as {
          version?: number;
          data?: { version: number };
        };
        // Interleaved attributes (as `Line2`'s) keep their version on their buffer
        const buffer = attribute.data ?? attribute;
        parts.push(name, bufferId(buffer), (buffer as { version?: number }).version ?? 0);
      }
      if (geometry.index) parts.push('i', bufferId(geometry.index), geometry.index.version);
    }
    const material = (object as { material?: Material | Material[] }).material;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      // Values that change its drawing without bumping its `version`
      const look = m as Material & {
        color?: { getHex(): number };
        linewidth?: number;
        dashed?: boolean;
        dashScale?: number;
        dashSize?: number;
        gapSize?: number;
        dashOffset?: number;
      };
      parts.push(
        'm',
        m.id,
        m.version,
        m.visible,
        m.opacity,
        look.color?.getHex() ?? '',
        look.linewidth ?? '',
        look.dashed ? `${look.dashScale} ${look.dashSize} ${look.gapSize} ${look.dashOffset}` : ''
      );
    }
  });
  return parts.join(',');
}

const start = new Vector3();
const end = new Vector3();
const box = new Box3();

/**
 * Where on the ground marks laid onto it are, as boxes across (`x`) and down (`z`) the scene,
 * `[minX, minZ, maxX, maxZ, ...]`: a line's every `run` segments one box (so a long route
 * winding across the map covers the tiles it crosses rather than all those its whole extent
 * does), anything else its own box
 */
export function drapeBoxes(content: Object3D, run = 32) {
  const boxes: number[] = [];
  content.updateMatrixWorld();
  content.traverseVisible((object) => {
    const geometry = (object as { geometry?: BufferGeometry }).geometry;
    if (!geometry) return;
    const from = geometry.attributes.instanceStart;
    const to = geometry.attributes.instanceEnd;
    if (from && to) {
      const count = Math.min(
        from.count,
        (geometry as { instanceCount?: number }).instanceCount ?? Infinity
      );
      for (let i = 0; i < count; i += run) {
        let minX = Infinity;
        let minZ = Infinity;
        let maxX = -Infinity;
        let maxZ = -Infinity;
        for (let k = i; k < Math.min(count, i + run); k++) {
          start.fromBufferAttribute(from, k).applyMatrix4(object.matrixWorld);
          end.fromBufferAttribute(to, k).applyMatrix4(object.matrixWorld);
          minX = Math.min(minX, start.x, end.x);
          minZ = Math.min(minZ, start.z, end.z);
          maxX = Math.max(maxX, start.x, end.x);
          maxZ = Math.max(maxZ, start.z, end.z);
        }
        if (Number.isFinite(minX + minZ + maxX + maxZ)) boxes.push(minX, minZ, maxX, maxZ);
      }
      return;
    }
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    box.copy(geometry.boundingBox!).applyMatrix4(object.matrixWorld);
    if (!box.isEmpty()) boxes.push(box.min.x, box.min.z, box.max.x, box.max.z);
  });
  return boxes;
}

/** Whether any of the `boxes` reaches into a rectangle, `margin` past its edges */
export function drapeReaches(
  boxes: ArrayLike<number>,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  margin: number
) {
  for (let i = 0; i < boxes.length; i += 4) {
    if (
      boxes[i] - margin <= maxX &&
      boxes[i + 2] + margin >= minX &&
      boxes[i + 1] - margin <= maxZ &&
      boxes[i + 3] + margin >= minZ
    )
      return true;
  }
  return false;
}

/** How the camera sees the ground: for lines laid onto it to be as wide on screen as they're asked */
export type GroundView = {
  /** From the ground (its height as its tiles' are) to pixels on screen, each times its depth */
  matrix: Matrix4;
  /** How many units of the scene a pixel spans facing the camera, a unit away */
  facing: number;
  /** The least depth taken: nearer (or behind the camera), it's off screen */
  least: number;
};

export function groundView(
  camera: Camera,
  /** The layer's size in pixels */
  { width, height }: { width: number; height: number },
  /** Where the ground's `(0, 0)` is in the scene, and its heights' scale and offset */
  origin: Vector3,
  scale: { k: number; b: number },
  /** How far the camera is from what it looks at */
  distance: number
): GroundView {
  const matrix = new Matrix4()
    .makeScale(width / 2, height / 2, 1)
    .multiply(camera.projectionMatrix)
    .multiply(camera.matrixWorldInverse)
    .multiply(step.makeTranslation(origin.x, origin.y + scale.b, origin.z))
    .multiply(step.makeScale(1, scale.k, 1));
  return {
    matrix,
    facing: 2 / (camera.projectionMatrix.elements[5] * height),
    least: camera instanceof PerspectiveCamera ? distance / 5 : 1,
  };
}
const step = new Matrix4();

/** How many times wider than facing the camera a line on ground slanting away from it can get */
const WIDEST = 4;

/** How deep a spot of the ground is in `view` */
function depthAt({ matrix: { elements: m }, least }: GroundView, x: number, y: number, z: number) {
  return Math.max(least, m[3] * x + m[7] * y + m[11] * z + m[15]);
}

/**
 * How wide across the ground a line has to be to look a pixel wide, at a level spot of it, running
 * along `x` and along `z`: as the lines' shader finds it (see `widenLines`)
 */
export function groundPixel(view: GroundView, x: number, y: number, z: number): [number, number] {
  const m = view.matrix.elements;
  const depth = depthAt(view, x, y, z);
  const sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / depth;
  const sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth;
  const [ax, ay] = [(m[0] - sx * m[3]) / depth, (m[1] - sy * m[3]) / depth];
  const [bx, by] = [(m[8] - sx * m[11]) / depth, (m[9] - sy * m[11]) / depth];
  const area = Math.max(Math.abs(ax * by - ay * bx), 1e-12);
  const most = WIDEST * depth * view.facing;
  return [Math.min(most, Math.hypot(ax, ay) / area), Math.min(most, Math.hypot(bx, by) / area)];
}

/** A tile's heights on its grid of `n` × `n`, and how they slope across and down, as a texture */
export function groundTexture(heights: Float32Array, n: number, width: number, depth: number) {
  const row = n + 1;
  const data = new Float32Array(4 * row * row);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const o = j * row + i;
      const [i0, i1] = [Math.max(0, i - 1), Math.min(n, i + 1)];
      const [j0, j1] = [Math.max(0, j - 1), Math.min(n, j + 1)];
      data[4 * o] = heights[o];
      data[4 * o + 1] = ((heights[j * row + i1] - heights[j * row + i0]) * n) / ((i1 - i0) * width);
      data[4 * o + 2] = ((heights[j1 * row + i] - heights[j0 * row + i]) * n) / ((j1 - j0) * depth);
    }
  }
  const texture = new DataTexture(data, row, row, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}

/** The ground lines are being drawn into (shared by every line's material), or none */
const uniforms = {
  lcOn: { value: 0 },
  /** How many times wider the shapes lines are drawn in are than they, to leave room to widen */
  lcMost: { value: 1 },
  lcView: { value: new Matrix4() },
  lcFacing: { value: 1 },
  lcLeast: { value: 1 },
  /** Its west, north, east and south edges */
  lcTile: { value: new Vector4() },
  lcGround: { value: null as DataTexture | null },
  lcGrid: { value: 1 },
  /** How many units of the scene a pixel drawn is */
  lcPixel: { value: 1 },
};

/** A tile lines are drawn into: where it is, its ground, and how many units a pixel drawn is */
export type LineTile = {
  min: Vector3;
  max: Vector3;
  heights: Float32Array;
  n: number;
  texture: DataTexture;
  pixel: number;
};

/** How many times wider lines can get than as wide as asked in `tile`'s own pixels */
export function widestIn(
  view: GroundView,
  { min, max, heights, n, pixel }: Omit<LineTile, 'texture'>
) {
  let depth = 0;
  for (const [i, j] of tileCorners) {
    const y = heights[j * n * (n + 1) + i * n];
    depth = Math.max(depth, depthAt(view, i ? max.x : min.x, y, j ? max.z : min.z));
  }
  // (And somewhat more, for ground beyond its corners)
  return (1.1 * WIDEST * depth * view.facing) / pixel;
}
/** A tile's corners, across and down */
export const tileCorners = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];

/**
 * Draw lines laid onto the ground (see `widenLines`) into `tile` as wide as they're to look in
 * `view`, or without one, as wide as they're asked in the tile's own pixels
 */
export function setLineTile(view?: GroundView, tile?: LineTile) {
  uniforms.lcOn.value = view && tile ? 1 : 0;
  uniforms.lcMost.value = view && tile ? widestIn(view, tile) : 1;
  uniforms.lcGround.value = tile?.texture ?? null;
  if (!view || !tile) return;
  uniforms.lcView.value.copy(view.matrix);
  uniforms.lcFacing.value = view.facing;
  uniforms.lcLeast.value = view.least;
  uniforms.lcTile.value.set(tile.min.x, tile.min.z, tile.max.x, tile.max.z);
  uniforms.lcGrid.value = tile.n;
  uniforms.lcPixel.value = tile.pixel;
}

const widened = new WeakSet<Material>();

/**
 * Let the lines among marks laid onto the ground be drawn into its tiles as wide as they're asked
 * to be on screen (see `setLineTile`): however far off the ground is, and however it slants away
 * from the camera, so a line's as wide all along, and from one tile to the next.  Returns their
 * materials
 */
export function widenLines(content: Object3D) {
  const materials: LineMaterial[] = [];
  content.traverse((object) => {
    const material = (object as { material?: LineMaterial }).material;
    if (!material?.isLineMaterial) return;
    materials.push(material);
    if (widened.has(material)) return;
    widened.add(material);
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          `uniform float lcMost;
          varying vec2 lcUv;
          varying vec2 lcAlong;
          void main() {`
        )
        .replace('offset *= linewidth;', 'offset *= linewidth * lcMost;')
        .replace(
          'gl_Position = clip;',
          `gl_Position = clip;
          // Across the tile, and up it (seen from straight above)
          lcUv = clip.xy * 0.5 + 0.5;
          lcAlong = ( modelMatrix * vec4( instanceEnd - instanceStart, 0.0 ) ).xz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform float lcOn;
          uniform float lcMost;
          uniform mat4 lcView;
          uniform float lcFacing;
          uniform float lcLeast;
          uniform vec4 lcTile;
          uniform sampler2D lcGround;
          uniform float lcGrid;
          uniform float lcPixel;
          varying vec2 lcUv;
          varying vec2 lcAlong;

          // How much of the shape it's drawn in a line fills here, to look as wide as it's asked
          float lcFill() {
            vec2 across = vec2( lcUv.x, 1.0 - lcUv.y );
            vec2 grid = across * lcGrid;
            ivec2 cell = ivec2( clamp( floor( grid ), 0.0, lcGrid - 1.0 ) );
            vec2 t = grid - vec2( cell );
            vec3 ground = mix(
              mix( texelFetch( lcGround, cell, 0 ).xyz, texelFetch( lcGround, cell + ivec2( 1, 0 ), 0 ).xyz, t.x ),
              mix( texelFetch( lcGround, cell + ivec2( 0, 1 ), 0 ).xyz, texelFetch( lcGround, cell + ivec2( 1, 1 ), 0 ).xyz, t.x ),
              t.y
            );
            vec2 at = mix( lcTile.xy, lcTile.zw, across );
            vec4 seen = lcView * vec4( at.x, ground.x, at.y, 1.0 );
            float depth = max( seen.w, lcLeast );
            vec2 spot = seen.xy / depth;
            // Where a step along the line, and one across it, go on screen
            vec2 along = normalize( lcAlong );
            vec4 a = lcView * vec4( along.x, dot( ground.yz, along ), along.y, 0.0 );
            vec2 side = vec2( - along.y, along.x );
            vec4 b = lcView * vec4( side.x, dot( ground.yz, side ), side.y, 0.0 );
            vec2 stepA = ( a.xy - spot * a.w ) / depth;
            vec2 stepB = ( b.xy - spot * b.w ) / depth;
            float area = abs( stepA.x * stepB.y - stepA.y * stepB.x );
            float wide = min( length( stepA ) / max( area, 1e-12 ), ${WIDEST.toFixed(1)} * depth * lcFacing );
            return wide / ( lcPixel * lcMost );
          }

          void main() {`
        )
        .replace(
          'float alpha = opacity;',
          `float alpha = opacity;
          if ( lcOn > 0.5 ) {
            // From its middle to its edge, round past its ends
            vec2 out_ = vec2( vUv.x, max( abs( vUv.y ) - 1.0, 0.0 ) ) / lcFill();
            float edge = length( out_ );
            alpha *= clamp( ( 1.0 - edge ) / max( fwidth( edge ), 1e-6 ) + 0.5, 0.0, 1.0 );
            if ( alpha <= 0.0 ) discard;
          }`
        );
    };
    const key = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${key()}-lc-line-widths`;
    material.needsUpdate = true;
  });
  return materials;
}
