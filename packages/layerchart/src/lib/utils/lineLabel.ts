/**
 * Placing a label along a line (ex. a street's name along it), as flat `[x0, y0, x1, y1, …]`
 * coordinates in pixels.
 */
import type { OcclusionRect } from './occlusion.js';

/**
 * The parts of a line inside the rectangle from `[x0, y0]` to `[x1, y1]` (a line leaving it and
 * coming back is in more than one)
 */
export function clipLine(
  coords: ArrayLike<number>,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number[][] {
  const parts: number[][] = [];
  let part: number[] | null = null;
  for (let i = 0; i + 3 < coords.length; i += 2) {
    const ax = coords[i];
    const ay = coords[i + 1];
    const bx = coords[i + 2];
    const by = coords[i + 3];
    // Liang–Barsky: how far along the segment it enters and leaves the rectangle
    const dx = bx - ax;
    const dy = by - ay;
    let t0 = 0;
    let t1 = 1;
    let inside = true;
    for (const [p, q] of [
      [-dx, ax - x0],
      [dx, x1 - ax],
      [-dy, ay - y0],
      [dy, y1 - ay],
    ]) {
      if (p === 0) {
        if (q < 0) inside = false;
      } else {
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    }
    if (!inside || t0 > t1) {
      part = null;
      continue;
    }
    const sx = ax + t0 * dx;
    const sy = ay + t0 * dy;
    const ex = ax + t1 * dx;
    const ey = ay + t1 * dy;
    if (!part || t0 > 0) {
      part = [sx, sy];
      parts.push(part);
    }
    part.push(ex, ey);
    // Leaving it partway: what comes next starts a new part
    if (t1 < 1) part = null;
  }
  return parts.filter((p) => p.length >= 4);
}

/** How far along a line each of its points is */
function lengthsAlong(points: ArrayLike<number>) {
  const lengths = [0];
  for (let i = 2; i < points.length; i += 2) {
    lengths.push(
      lengths[lengths.length - 1] +
        Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
    );
  }
  return lengths;
}

/** The point `distance` along a line, and the index of the point it comes before */
function pointAlong(points: ArrayLike<number>, lengths: number[], distance: number) {
  // The first point at least that far along (but the first), by halves
  let lo = 1;
  let hi = lengths.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid] < distance) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const span = lengths[i] - lengths[i - 1] || 1;
  const t = (distance - lengths[i - 1]) / span;
  return {
    i,
    x: points[2 * i - 2] + t * (points[2 * i] - points[2 * i - 2]),
    y: points[2 * i - 1] + t * (points[2 * i + 1] - points[2 * i - 1]),
  };
}

/** The part of a line from `from` to `to` along it */
function stretchOf(points: ArrayLike<number>, lengths: number[], from: number, to: number) {
  const start = pointAlong(points, lengths, from);
  const end = pointAlong(points, lengths, to);
  const stretch = [start.x, start.y];
  for (let i = start.i; i < end.i; i++) stretch.push(points[2 * i], points[2 * i + 1]);
  stretch.push(end.x, end.y);
  return stretch;
}

/** Whether a line bends by no more than `maxTurn` (radians) at any point, nor twice that in all */
function straightEnough(points: number[], maxTurn: number) {
  let total = 0;
  let previous: number | null = null;
  for (let i = 2; i < points.length; i += 2) {
    const dx = points[i] - points[i - 2];
    const dy = points[i + 1] - points[i - 1];
    if (Math.hypot(dx, dy) < 0.5) continue;
    const angle = Math.atan2(dy, dx);
    if (previous != null) {
      let turn = Math.abs(angle - previous);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (turn > maxTurn) return false;
      total += turn;
      if (total > maxTurn * 2) return false;
    }
    previous = angle;
  }
  return true;
}

export type LineLabelPlacement = {
  /** The stretch of the line the label lies along, running left to right (so it reads upright) */
  points: number[];
  /** Its middle */
  x: number;
  y: number;
};

/**
 * Where along a line a `width` × `height` label fits: a stretch of it that long (and `height` more,
 * for room at its ends) that bends little and lies wholly within `bounds`, as near the line's
 * middle as can be found.  `null` where none does.
 */
export function placeAlongLine(
  points: ArrayLike<number>,
  width: number,
  height: number,
  bounds: { width: number; height: number },
  { maxTurn = Math.PI / 6 }: { maxTurn?: number } = {}
): LineLabelPlacement | null {
  if (points.length < 4) return null;
  const margin = height / 2;
  // None of it on screen
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    x0 = Math.min(x0, points[i]);
    x1 = Math.max(x1, points[i]);
    y0 = Math.min(y0, points[i + 1]);
    y1 = Math.max(y1, points[i + 1]);
  }
  if (x1 < margin || x0 > bounds.width - margin || y1 < margin || y0 > bounds.height - margin)
    return null;
  const lengths = lengthsAlong(points);
  const total = lengths[lengths.length - 1];
  const half = (width + height) / 2;
  if (total < half * 2) return null;
  const step = Math.max(4, height / 2);
  // From the middle out, either way in turn
  const steps = Math.ceil((total / 2 - half) / step);
  for (let k = 0; k <= 2 * steps; k++) {
    const middle = total / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
    if (middle - half < 0 || middle + half > total) continue;
    // Its ends first (where most out of bounds are)
    const outside = (p: { x: number; y: number }) =>
      p.x < margin || p.x > bounds.width - margin || p.y < margin || p.y > bounds.height - margin;
    if (
      outside(pointAlong(points, lengths, middle - half)) ||
      outside(pointAlong(points, lengths, middle + half))
    )
      continue;
    const stretch = stretchOf(points, lengths, middle - half, middle + half);
    let inBounds = true;
    for (let i = 0; i < stretch.length; i += 2) {
      const x = stretch[i];
      const y = stretch[i + 1];
      if (x < margin || x > bounds.width - margin || y < margin || y > bounds.height - margin) {
        inBounds = false;
        break;
      }
    }
    if (!inBounds || !straightEnough(stretch, maxTurn)) continue;
    // Read left to right
    if (stretch[stretch.length - 2] < stretch[0]) {
      const reversed: number[] = [];
      for (let i = stretch.length - 2; i >= 0; i -= 2) reversed.push(stretch[i], stretch[i + 1]);
      stretch.splice(0, stretch.length, ...reversed);
    }
    const center = stretchOf(stretch, lengthsAlong(stretch), half, half);
    return { points: stretch, x: center[0], y: center[1] };
  }
  return null;
}

/** Squares `size` across down a line every half `size`, covering a label of that height along it */
export function boxesAlongLine(points: ArrayLike<number>, size: number): OcclusionRect[] {
  const lengths = lengthsAlong(points);
  const total = lengths[lengths.length - 1];
  const boxes: OcclusionRect[] = [];
  const count = Math.max(1, Math.ceil(total / (size / 2)));
  for (let k = 0; k <= count; k++) {
    const [x, y] = stretchOf(points, lengths, (k / count) * total, (k / count) * total);
    boxes.push({ x: x - size / 2, y: y - size / 2, width: size, height: size });
  }
  return boxes;
}

/** SVG path data through a line's points */
export function linePath(points: ArrayLike<number>) {
  let d = '';
  for (let i = 0; i < points.length; i += 2) {
    d += `${i ? 'L' : 'M'}${points[i].toFixed(1)},${points[i + 1].toFixed(1)}`;
  }
  return d;
}
