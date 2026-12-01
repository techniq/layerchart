import {
  BufferGeometry,
  ExtrudeGeometry,
  LineCurve,
  ShapeGeometry,
  ShapePath,
  Vector2,
  type Path,
} from 'three';

/**
 * A canvas-like drawing context (as `d3-geo`'s `geoPath` and `d3-shape`'s generators draw to)
 * that records into a three.js `ShapePath` for filling, and polylines for stroking.  Shapes are
 * kept with `y` flipped, so a rotation stands them on the floor (see `extrude`).
 */
export class ShapeContext {
  readonly path = new ShapePath();
  /** Every outline drawn, as `[x, y]` points in chart pixels */
  readonly lines: [number, number][][] = [];
  #line: [number, number][] | null = null;
  #start: [number, number] | null = null;
  /**
   * Past a point that isn't finite (ex. a pole through a projection without a clip extent): the
   * rest is left out, as an SVG path stops drawing at a value it can't read
   */
  #broken = false;

  /** Whether drawing stops here, at values that aren't all finite */
  #stops(...values: number[]) {
    if (!this.#broken && !values.every(Number.isFinite)) this.#broken = true;
    return this.#broken;
  }

  moveTo(x: number, y: number) {
    if (this.#stops(x, y)) return;
    this.path.moveTo(x, -y);
    this.#line = [[x, y]];
    this.lines.push(this.#line);
    this.#start = [x, y];
  }

  lineTo(x: number, y: number) {
    if (this.#stops(x, y)) return;
    if (!this.#line) return this.moveTo(x, y);
    this.path.lineTo(x, -y);
    this.#line.push([x, y]);
  }

  closePath() {
    if (this.#broken) return;
    (this.path.currentPath as Path | null)?.closePath();
    if (this.#line && this.#start) this.#line.push([...this.#start]);
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    if (this.#stops(cx, cy, x, y)) return;
    this.path.quadraticCurveTo(cx, -cy, x, -y);
    this.#line?.push([x, y]);
  }

  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
    if (this.#stops(c1x, c1y, c2x, c2y, x, y)) return;
    this.path.bezierCurveTo(c1x, -c1y, c2x, -c2y, x, -y);
    this.#line?.push([x, y]);
  }

  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false) {
    if (this.#stops(x, y, r, a0, a1)) return;
    // Flipping `y` mirrors angles, and with them which way round the arc goes
    const start: [number, number] = [x + r * Math.cos(a0), y + r * Math.sin(a0)];
    if (!this.#line) this.moveTo(...start);
    else this.lineTo(...start);
    (this.path.currentPath as Path).absarc(x, -y, r, -a0, -a1, !ccw);
    // Outlines follow the arc in steps, the way round a canvas' `arc` goes (ex. a corner's arc
    // from just under π to just over -π is short, not most of a turn)
    const tau = Math.PI * 2;
    const turn = ccw ? a0 - a1 : a1 - a0;
    const sweep = Math.abs(a1 - a0) >= tau ? tau : ((turn % tau) + tau) % tau;
    const steps = Math.max(2, Math.ceil((sweep / Math.PI) * 16));
    for (let i = 1; i <= steps; i++) {
      const a = a0 + ((ccw ? -1 : 1) * sweep * i) / steps;
      this.#line!.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
  }

  rect(x: number, y: number, w: number, h: number) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }
}

/**
 * A shape standing on the floor from height `z0` to `z1` (in pixels), in the scene's axes — or
 * lying flat at `z0` when they're (nearly) the same.  `null` when there's nothing to fill.
 */
export function extrude(
  context: ShapeContext,
  z0: number,
  z1: number,
  curveSegments = 8,
  /** Without the slivers a geo projection's clipping leaves (see `fillable`) */
  clipped = false
): BufferGeometry | null {
  const shapes = (clipped ? fillable(context.path) : context.path).toShapes();
  if (!shapes.length) return null;
  const depth = Math.abs(z1 - z0);
  const geometry =
    depth > 0.01
      ? new ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments })
      : new ShapeGeometry(shapes, curveSegments);
  // The shape's `(x, -y)` and extrusion along `z` turn to the scene's `(x, height, y)`
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, Math.min(z0, z1), 0);
  return geometry;
}

/** How far (in pixels) a point can stray from a line and still count as on it */
const ON_LINE = 0.05;

/**
 * `path` as triangulating fills it as a canvas does (`nonzero`): without the slivers a geo
 * projection's clipping leaves, which earcut fills well past their outline.  An outline drawn out
 * along a line and back (ex. a time zone's to a pole, where the projection makes the pole a line)
 * loses that spike, and an outline enclosing nothing (ex. one left at a single point) is dropped.
 * Outlines with curves are kept as they are.
 */
function fillable(path: ShapePath): ShapePath {
  for (let i = path.subPaths.length - 1; i >= 0; i--) {
    const sub = path.subPaths[i];
    const curves = sub.curves as LineCurve[];
    if (!curves.length || !curves.every((curve) => curve instanceof LineCurve)) continue;
    // Its points, as they are (not copied)
    const original = [curves[0].v1];
    for (const curve of curves) original.push(curve.v2);
    const { ring: points, spiked } = clean(original);
    if (points.length < 3 || Math.abs(signedArea(points)) < 1e-3) {
      path.subPaths.splice(i, 1);
    } else if (spiked) {
      // Redrawn only when it had a spike: repeated points (common) earcut takes as they are
      sub.curves.length = 0;
      sub.setFromPoints(points);
    }
  }
  return path;
}

/** An outline's points without repeats, and without any point it reaches only to turn back */
export function withoutSpikes(points: Vector2[]): Vector2[] {
  return clean(points).ring;
}

/** `withoutSpikes`, and whether it had any spikes (more than repeats) */
function clean(points: Vector2[]) {
  let spiked = false;
  const ring = points.filter((p, i) => i === 0 || p.distanceToSquared(points[i - 1]) > 1e-6);
  if (ring.length > 1 && ring[0].distanceToSquared(ring[ring.length - 1]) <= 1e-6) ring.pop();
  // Round the outline (it's closed), until a lap removes nothing
  let removed = true;
  while (removed && ring.length >= 3) {
    removed = false;
    for (let i = 0; i < ring.length && ring.length >= 3; ) {
      const a = ring[(i + ring.length - 1) % ring.length];
      const b = ring[i];
      const c = ring[(i + 1) % ring.length];
      // A repeat, the tip of an outline back over itself, or a spike's
      if (a.distanceToSquared(b) <= 1e-6 || a.distanceToSquared(c) <= 1e-6 || turnsBack(a, b, c)) {
        ring.splice(i, 1);
        removed = spiked = true;
      } else {
        i++;
      }
    }
  }
  return { ring, spiked };
}

/** Whether going `a` → `b` → `c` goes out along a line and back */
function turnsBack(a: Vector2, b: Vector2, c: Vector2) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  if (abx * bcx + aby * bcy >= 0) return false;
  // `c` on the line through `a` and `b`, or `a` on the one through `b` and `c` (the longer leg)
  const ab = Math.hypot(abx, aby);
  const bc = Math.hypot(bcx, bcy);
  const cross = Math.abs(abx * bcy - aby * bcx);
  return cross / Math.max(ab, bc) <= ON_LINE;
}

function signedArea(points: Vector2[]) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    area += p.x * q.y - q.x * p.y;
  }
  return area / 2;
}
