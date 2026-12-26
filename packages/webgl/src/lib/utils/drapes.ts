import { Box3, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';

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
