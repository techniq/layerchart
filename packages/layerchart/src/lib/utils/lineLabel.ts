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

/**
 * Lines of the same text running on from one another (one's end another's start, ex. a street's
 * blocks) joined into one, so its label fits along them though not along each, and is spaced along
 * the whole: each with the first's own properties
 */
export function joinLines<T extends { text: string; points: ArrayLike<number> }>(lines: T[]): T[] {
  type Chain = { line: T; parts: ArrayLike<number>[] };
  const starts = new Map<string, Chain>();
  const ends = new Map<string, Chain>();
  const chains = new Set<Chain>();
  for (const line of lines) {
    const { text, points } = line;
    const start = `${text}|${points[0]}|${points[1]}`;
    const end = `${text}|${points[points.length - 2]}|${points[points.length - 1]}`;
    const chain: Chain = { line, parts: [points] };
    chains.add(chain);
    if (!text) continue;
    const before = ends.get(start);
    if (before) {
      ends.delete(start);
      chains.delete(chain);
      before.parts.push(points);
    }
    const joined = before ?? chain;
    const after = starts.get(end);
    if (after && after !== joined) {
      starts.delete(end);
      chains.delete(after);
      joined.parts.push(...after.parts);
      const last = after.parts[after.parts.length - 1];
      ends.set(`${text}|${last[last.length - 2]}|${last[last.length - 1]}`, joined);
    } else ends.set(end, joined);
    if (!before) starts.set(start, joined);
  }
  return [...chains].map(({ line, parts }) => {
    if (parts.length === 1) return line;
    const points = Array.from(parts[0]);
    for (const part of parts.slice(1)) {
      for (let i = 2; i < part.length; i++) points.push(part[i]);
    }
    return { ...line, points };
  });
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

/** The point of a line at an anchor (a fractional point index, from `anchorsAlongLine`) */
export function pointAtAnchor(points: ArrayLike<number>, anchor: number): [x: number, y: number] {
  const i = Math.min(Math.max(Math.floor(anchor), 0), Math.max(points.length / 2 - 2, 0)) * 2;
  const t = points.length > 2 ? anchor - i / 2 : 0;
  const along = (k: number) => points[k] + (t ? t * (points[k + 2] - points[k]) : 0);
  return [along(i), along(i + 1)];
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
  /** The anchor it's at (of those given `placeAtAnchors`) */
  anchor: number;
  /** Whether any of it is within the bounds (else only within their `margin` past them) */
  drawn: boolean;
};

/**
 * Where along a line to try its label: its middle, then every `spacing` (in the line's own units)
 * out from it either way in turn, as fractional point indices (`i + t`: `t` of the way from point
 * `i` to the next).  Found in the units it's stored in (ex. a tile's), they stay on the same spots
 * however the line is then drawn, so its labels don't slide along it as the map moves.
 *
 * Where the line comes in at its start from past it (`comesIn`, ex. from the tile beside it),
 * they're at least half `spacing` in from there instead (none, on a line shorter than that), so its
 * labels aren't beside those of the part before: only at its start, as the part before ends there.
 */
export function anchorsAlongLine(
  points: ArrayLike<number>,
  spacing: number,
  comesIn = false
): number[] {
  if (points.length < 4) return [];
  const lengths = lengthsAlong(points);
  const total = lengths[lengths.length - 1];
  const anchors: number[] = [];
  const add = (distance: number) => {
    const { i } = pointAlong(points, lengths, distance);
    const span = lengths[i] - lengths[i - 1];
    anchors.push(i - 1 + (span ? (distance - lengths[i - 1]) / span : 0));
  };
  if (comesIn && spacing > 0) {
    // As many as there's room for, about the middle of what's left
    const from = spacing / 2;
    if (total < from) return [];
    const more = Math.floor((total - from) / spacing);
    for (let k = 0; k <= more; k++) add((from + total - more * spacing) / 2 + k * spacing);
    return anchors;
  }
  const middle = total / 2;
  const count = spacing > 0 ? Math.floor(middle / spacing) : 0;
  for (let k = 0; k <= 2 * count; k++) {
    add(middle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * spacing);
  }
  return anchors;
}

/**
 * Where a `width` × `height` label lies along a line at each of its `anchors` (fractional point
 * indices, from `anchorsAlongLine`): the stretch of it that long (and `height` more, for room at its
 * ends) about each, where it bends little and some of it is within `bounds` (the rest cut off at
 * their edge), or within `margin` pixels past them (ex. to keep others from it before it's drawn).
 * Those that don't fit are left out, rather than moved, so a label stays put.
 */
export function placeAtAnchors(
  points: ArrayLike<number>,
  anchors: number[],
  width: number,
  height: number,
  bounds: { width: number; height: number },
  { maxTurn = Math.PI / 6, margin = 0 }: { maxTurn?: number; margin?: number } = {}
): LineLabelPlacement[] {
  const placements: LineLabelPlacement[] = [];
  const count = points.length / 2;
  if (count < 2 || !anchors.length) return placements;
  const half = (width + height) / 2;
  /** Whether a box reaches within `pad` pixels of the bounds */
  const within = (x0: number, y0: number, x1: number, y1: number, pad: number) =>
    x1 >= -pad && x0 <= bounds.width + pad && y1 >= -pad && y0 <= bounds.height + pad;
  // None of it near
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
  if (!within(x0, y0, x1, y1, margin + half)) return placements;
  const lengths = lengthsAlong(points);
  const total = lengths[lengths.length - 1];
  if (total < half * 2) return placements;
  for (const anchor of anchors) {
    const i = Math.min(Math.max(Math.floor(anchor), 0), count - 2);
    const at = lengths[i] + (anchor - i) * (lengths[i + 1] - lengths[i]);
    if (at - half < 0 || at + half > total) continue;
    const stretch = stretchOf(points, lengths, at - half, at + half);
    // Some of it on screen (or near)
    let sx0 = Infinity;
    let sy0 = Infinity;
    let sx1 = -Infinity;
    let sy1 = -Infinity;
    for (let j = 0; j < stretch.length; j += 2) {
      sx0 = Math.min(sx0, stretch[j]);
      sx1 = Math.max(sx1, stretch[j]);
      sy0 = Math.min(sy0, stretch[j + 1]);
      sy1 = Math.max(sy1, stretch[j + 1]);
    }
    if (!within(sx0, sy0, sx1, sy1, margin) || !straightEnough(stretch, maxTurn)) continue;
    const drawn = within(sx0, sy0, sx1, sy1, 0);
    // Read left to right
    if (stretch[stretch.length - 2] < stretch[0]) {
      const reversed: number[] = [];
      for (let j = stretch.length - 2; j >= 0; j -= 2) reversed.push(stretch[j], stretch[j + 1]);
      stretch.splice(0, stretch.length, ...reversed);
    }
    const center = stretchOf(stretch, lengthsAlong(stretch), half, half);
    placements.push({ points: stretch, x: center[0], y: center[1], anchor, drawn });
  }
  return placements;
}

/** A line to label, in a tile's own units: its points, its spots to try (`anchorsAlongLine`), its label's size */
export type TileLine = {
  text: string;
  points: ArrayLike<number>;
  anchors: number[];
  width: number;
  height: number;
};

/**
 * Of a tile's lines' `anchors`, those their labels fit at (as `placeAtAnchors` finds, on any
 * screen), and no nearer than `spacing` to one of the same text kept before them (the lines taken
 * in turn): found from the tile alone (in its own units), so which are tried doesn't change as the
 * map moves.  For each line, the anchors kept.
 */
export function spaceAnchors(
  lines: TileLine[],
  spacing: number,
  { maxTurn = Math.PI / 6 }: { maxTurn?: number } = {}
): number[][] {
  const kept = new Map<string, number[]>();
  const anywhere = { width: 0, height: 0 };
  return lines.map(({ text, points, anchors, width, height }) => {
    const fits = placeAtAnchors(points, anchors, width, height, anywhere, {
      maxTurn,
      margin: Infinity,
    });
    let same = kept.get(text);
    if (!same) kept.set(text, (same = []));
    const spaced: number[] = [];
    for (const { x, y, anchor } of fits) {
      let near = false;
      for (let i = 0; i < same.length && !near; i += 2) {
        near = Math.hypot(same[i] - x, same[i + 1] - y) < spacing;
      }
      if (near) continue;
      same.push(x, y);
      spaced.push(anchor);
    }
    return spaced;
  });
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
