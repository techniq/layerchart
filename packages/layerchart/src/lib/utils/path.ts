/**
 * Convert easing into path data with number of points
 * see: https://svelte.dev/examples#easing
 */
export function getEasingPath(easing: (t: number) => number, count = 1000) {
  let pathData = `M0 ${count}`;
  for (let i = 1; i <= count; i++) {
    pathData += `
			L${(i / count) * count}
			${count - easing(i / count) * count}
		`;
  }

  return pathData;
}

/** Create circle using path data.  Useful for labels.  See also d3-shape's arc */
export function circlePath(dimensions: {
  cx: number;
  cy: number;
  r: number;
  sweep?: 'inside' | 'outside';
}) {
  // https://developer.mozilla.org/en-US/docs/Web/SVG/Tutorial/Paths#arcs
  const { cx, cy, r, sweep = 'outside' } = dimensions;
  // sweep: 0 (inside), 1 (outside)
  const _sweep = sweep === 'outside' ? 1 : 0;

  return `
    M ${cx - r} ${cy}
    a ${r},${r} 0 1,${_sweep} ${r * 2},0
    a ${r},${r} 0 1,${_sweep} -${r * 2},0
  `;
}

/**
 * @deprecated Use `vectorSpikePath` or the `Vector` component with `shape="spike"` instead.
 * Create spike (triangle) using path data
 */
export function spikePath({
  x,
  y,
  width,
  height,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  return transformVectorPath(vectorSpikePath({ length: height, anchor: 'start', width }), x, y, 0);
}

/** Create rounded polygon path
 *
 * @param coords - Array of points (x, y)
 * @param radius - Radius of the curve
 * @returns String of path data
 */
export function roundedPolygonPath(coords: { x: number; y: number }[], radius: number) {
  if (radius === 0) {
    // Simple polygon with straight lines
    return `M${coords[0].x},${coords[0].y}${coords
      .slice(1)
      .map((p) => `L${p.x},${p.y}`)
      .join('')}Z`;
  }

  let path = '';
  const length = coords.length + 1;
  for (let i = 0; i < length; i++) {
    const a = coords[i % coords.length];
    const b = coords[(i + 1) % coords.length];
    const t = Math.min(radius / Math.hypot(b.x - a.x, b.y - a.y), 0.5);

    if (i == 0) path += `M${a.x * (1 - t) + b.x * t},${a.y * (1 - t) + b.y * t}`;
    if (i > 0) path += `Q${a.x},${a.y} ${a.x * (1 - t) + b.x * t},${a.y * (1 - t) + b.y * t}`;
    if (i < length - 1) path += `L${a.x * t + b.x * (1 - t)},${a.y * t + b.y * (1 - t)}`;
  }
  path += 'Z';
  return path;
}

/**
 * SVG path `d` attribute for a rectangle with per-corner rounding.
 * Corners are ordered `[top-left, top-right, bottom-right, bottom-left]`
 * (matching CSS `border-radius` shorthand). Path is drawn clockwise from
 * the top-left corner.
 */
export function roundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  [tl, tr, br, bl]: [number, number, number, number]
): string {
  const topEdge = width - tl - tr;
  const rightEdge = height - tr - br;
  const bottomEdge = width - br - bl;
  const leftEdge = height - bl - tl;
  return [
    `M${x + tl},${y}`,
    `h${topEdge}`,
    tr > 0 ? `a${tr},${tr} 0 0 1 ${tr},${tr}` : '',
    `v${rightEdge}`,
    br > 0 ? `a${br},${br} 0 0 1 ${-br},${br}` : '',
    `h${-bottomEdge}`,
    bl > 0 ? `a${bl},${bl} 0 0 1 ${-bl},${-bl}` : '',
    `v${-leftEdge}`,
    tl > 0 ? `a${tl},${tl} 0 0 1 ${tl},${-tl}` : '',
    'z',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Normalize a dash-array value (CSS `stroke-dasharray`) to a numeric array.
 * Accepts `"4 2"`, `"4,2"`, `[4, 2]`, or a single number (e.g. `4` → `[4, 4]`).
 * Returns `null` when the input is empty or all zeros (i.e. solid stroke).
 */
export function parseDashArray(value: string | number | number[] | undefined): number[] | null {
  if (value == null || value === '' || value === 'none') return null;
  let arr: number[];
  if (typeof value === 'number') {
    arr = [value, value];
  } else if (Array.isArray(value)) {
    arr = value.filter((n) => Number.isFinite(n));
  } else {
    arr = value
      .split(/[\s,]+/)
      .filter((s) => s.length > 0)
      .map((s) => Number(s.replace('px', '')))
      .filter((n) => Number.isFinite(n));
  }
  if (arr.length === 0 || arr.every((n) => n === 0)) return null;
  // SVG/Canvas semantics: an odd-length array is repeated (e.g. `[5]` → `[5, 5]`)
  if (arr.length % 2 === 1) arr = [...arr, ...arr];
  return arr;
}

/**
 * Build a CSS `repeating-linear-gradient` string approximating a `stroke-dasharray`
 * pattern along a horizontal line (use with `background` on a rotated `<div>`).
 * Alternates stops between `color` (dash) and `transparent` (gap) to match SVG.
 */
export function dashArrayToGradient(
  dashArray: number[],
  color: string,
  direction: string = 'to right'
): string {
  const stops: string[] = [];
  let offset = 0;
  for (let i = 0; i < dashArray.length; i++) {
    const length = dashArray[i];
    const isDash = i % 2 === 0;
    const c = isDash ? color : 'transparent';
    stops.push(`${c} ${offset}px ${offset + length}px`);
    offset += length;
  }
  return `repeating-linear-gradient(${direction}, ${stops.join(', ')})`;
}

/** Vector anchor position */
export type VectorAnchor = 'start' | 'middle' | 'end';

/**
 * Create arrow vector path data (pointing up by default).
 * The path is centered on the anchor point at origin — use SVG `transform` to position and rotate.
 *
 * The arrow consists of a stem line with a V-shaped arrowhead at the tip.
 */
export function vectorArrowPath({
  length,
  anchor = 'middle',
  width = 5,
}: {
  length: number;
  anchor?: VectorAnchor;
  /** Total width of the arrowhead (wing tip to wing tip). */
  width?: number;
}) {
  const halfWidth = width / 2;

  // Compute y-offsets for base and tip relative to anchor point at origin
  let baseY: number, tipY: number;
  switch (anchor) {
    case 'start':
      baseY = 0;
      tipY = -length;
      break;
    case 'end':
      baseY = length;
      tipY = 0;
      break;
    case 'middle':
    default:
      baseY = length / 2;
      tipY = -length / 2;
      break;
  }

  // Stem from base to tip, then arrowhead wings at the tip
  return `M0,${baseY}L0,${tipY}M${-halfWidth},${tipY + width}L0,${tipY}L${halfWidth},${tipY + width}`;
}

/**
 * Create spike (filled triangle) vector path data (pointing up by default).
 * The path is centered on the anchor point at origin — use SVG `transform` to position and rotate.
 */
export function vectorSpikePath({
  length,
  anchor = 'start',
  width = 3,
}: {
  length: number;
  anchor?: VectorAnchor;
  width?: number;
}) {
  const halfWidth = width / 2;

  let baseY: number, tipY: number;
  switch (anchor) {
    case 'start':
      baseY = 0;
      tipY = -length;
      break;
    case 'end':
      baseY = length;
      tipY = 0;
      break;
    case 'middle':
    default:
      baseY = length / 2;
      tipY = -length / 2;
      break;
  }

  return `M${-halfWidth},${baseY}L0,${tipY}L${halfWidth},${baseY}`;
}

/**
 * Create filled arrow vector path data (pointing up by default).
 * The path is centered on the anchor point at origin — use SVG `transform` to position and rotate.
 *
 * The shape has a tapered tail that widens into a triangular arrowhead at the tip.
 */
export function vectorArrowFilledPath({
  length,
  anchor = 'middle',
  width = length * 0.3,
}: {
  length: number;
  anchor?: VectorAnchor;
  /** Total width of the arrowhead. Defaults to 30% of length. */
  width?: number;
}) {
  let baseY: number, tipY: number;
  switch (anchor) {
    case 'start':
      baseY = 0;
      tipY = -length;
      break;
    case 'end':
      baseY = length;
      tipY = 0;
      break;
    case 'middle':
    default:
      baseY = length / 2;
      tipY = -length / 2;
      break;
  }

  const headLength = Math.max(3, length * 0.3);
  const headSpike = headLength * 0.2;
  const headWidth = Math.max(2, width);
  const tailWidth = headWidth * 0.3;

  // Path points (relative to base→tip axis)
  const headStart = tipY + headLength;
  const spikeY = headStart - headSpike;

  return [
    `M0,${baseY}`,
    `L${tailWidth / 2},${spikeY}`,
    `L${headWidth / 2},${headStart}`,
    `L0,${tipY}`,
    `L${-headWidth / 2},${headStart}`,
    `L${-tailWidth / 2},${spikeY}`,
    'Z',
  ].join('');
}

/**
 * Apply rotation (degrees) and translation to a path string containing only M and L commands
 * with absolute coordinates. Converts local vector path data to absolute positioned coordinates.
 */
export function transformVectorPath(pathData: string, cx: number, cy: number, rotateDeg: number) {
  const rad = (rotateDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return pathData.replace(/([ML])(-?\d*\.?\d+),(-?\d*\.?\d+)/g, (_match, cmd, xStr, yStr) => {
    const lx = Number(xStr);
    const ly = Number(yStr);
    const ax = cx + lx * cos - ly * sin;
    const ay = cy + lx * sin + ly * cos;
    return `${cmd}${ax},${ay}`;
  });
}

/** Flatten all `y` coordinates to `0` */
export function flattenPathData(pathData: string, yOverride = 0) {
  let result = pathData;

  // Match commands with y-coordinates, and replace `y` coordinate with `0` (or override such as `yScale(0)`)
  result = result.replace(/([MLTQCSAZ])(-?\d*\.?\d+),(-?\d*\.?\d+)/g, (match, command, x, y) => {
    return `${command}${x},${yOverride}`;
  });

  // Replace all vertical line commands (ex. `v123`) with `0` height
  result = result.replace(/([v])(-?\d*\.?\d+)/g, (match, command, l) => {
    return `${command}${0}`;
  });

  // Flatten relative elliptical arc commands (ex. `a4,4 0 0 1 4,4`) — zero out ry and dy
  result = result.replace(
    /a(-?\d*\.?\d+),(-?\d*\.?\d+) (\d+) (\d+) (\d+) (-?\d*\.?\d+),(-?\d*\.?\d+)/g,
    (match, rx, ry, rot, large, sweep, dx, dy) => {
      return `a${rx},0 ${rot} ${large} ${sweep} ${dx},0`;
    }
  );

  return result;
}

/** Points along an SVG elliptical arc, via the SVG spec's endpoint-to-centre conversion */
function arcPoints(
  x0: number,
  y0: number,
  rx: number,
  ry: number,
  rotation: number,
  largeArc: boolean,
  sweep: boolean,
  x1: number,
  y1: number
): Array<[number, number]> {
  if (!rx || !ry || (x0 === x1 && y0 === y1)) return [[x1, y1]];
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const dx = (x0 - x1) / 2;
  const dy = (y0 - y1) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  // Radii too small to reach are scaled up until they do
  const scale = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (scale > 1) {
    rx *= Math.sqrt(scale);
    ry *= Math.sqrt(scale);
  }
  const sign = largeArc === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
  const den = rx * rx * py * py + ry * ry * px * px;
  const k = sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (k * rx * py) / ry;
  const cyp = (-k * ry * px) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x1) / 2;
  const cy = sin * cxp + cos * cyp + (y0 + y1) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const start = angle(1, 0, (px - cxp) / rx, (py - cyp) / ry);
  let delta = angle((px - cxp) / rx, (py - cyp) / ry, (-px - cxp) / rx, (-py - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  // Steps fine enough that each strays at most a quarter pixel from the arc
  const r = Math.max(rx, ry);
  const stepAngle = Math.min(Math.PI / 18, 2 * Math.acos(Math.max(-1, 1 - 0.25 / r)));
  const steps = Math.max(1, Math.ceil(Math.abs(delta) / Math.max(stepAngle, Math.PI / 180)));
  const points: Array<[number, number]> = [];
  for (let s = 1; s <= steps; s++) {
    const t = start + (delta * s) / steps;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    points.push(s === steps ? [x1, y1] : [cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  return points;
}

/** Fewest steps a curve segment is flattened into by `pathRings` */
const CURVE_STEPS = 8;

/** The closed rings of an SVG path's `d`, one per subpath, with curves and arcs flattened */
export function pathRings(d: string): Array<Array<[number, number]>> {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const rings: Array<Array<[number, number]>> = [];
  let ring: Array<[number, number]> = [];
  let x = 0;
  let y = 0;
  let start: [number, number] = [0, 0];
  // The last curve's second control point, for `S` / `T` to reflect
  let control: [number, number] | null = null;
  let command = '';
  let i = 0;

  const num = () => Number(tokens[i++]);
  const finish = () => {
    if (ring.length > 2) rings.push(ring);
    ring = [];
  };
  const to = (nx: number, ny: number) => {
    x = nx;
    y = ny;
    ring.push([x, y]);
  };
  const curve = (points: Array<[number, number]>) => {
    // Bézier of any order through `points`, from the current point
    const all: Array<[number, number]> = [[x, y], ...points];
    let length = 0;
    for (let k = 1; k < all.length; k++) {
      length += Math.hypot(all[k][0] - all[k - 1][0], all[k][1] - all[k - 1][1]);
    }
    const steps = Math.min(64, Math.max(CURVE_STEPS, Math.ceil(length / 4)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      let level = all;
      while (level.length > 1) {
        level = level.slice(1).map(([px, py], k) => {
          const [qx, qy] = level[k];
          return [qx + (px - qx) * t, qy + (py - qy) * t] as [number, number];
        });
      }
      ring.push(level[0]);
    }
    [x, y] = points[points.length - 1];
    control = points.length > 1 ? points[points.length - 2] : null;
  };

  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++];
    const relative = command === command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    const reflected = (): [number, number] =>
      control ? [2 * x - control[0], 2 * y - control[1]] : [x, y];
    switch (command.toUpperCase()) {
      case 'M':
        finish();
        start = [ox + num(), oy + num()];
        to(...start);
        // Further pairs after a move are lines
        command = relative ? 'l' : 'L';
        control = null;
        break;
      case 'L':
        to(ox + num(), oy + num());
        control = null;
        break;
      case 'H':
        to(ox + num(), y);
        control = null;
        break;
      case 'V':
        to(x, oy + num());
        control = null;
        break;
      case 'C':
        curve([
          [ox + num(), oy + num()],
          [ox + num(), oy + num()],
          [ox + num(), oy + num()],
        ]);
        break;
      case 'S':
        curve([reflected(), [ox + num(), oy + num()], [ox + num(), oy + num()]]);
        break;
      case 'Q':
        curve([
          [ox + num(), oy + num()],
          [ox + num(), oy + num()],
        ]);
        break;
      case 'T': {
        const c = reflected();
        curve([c, [ox + num(), oy + num()]]);
        control = c;
        break;
      }
      case 'A': {
        const rx = Math.abs(num());
        const ry = Math.abs(num());
        const rotation = (num() * Math.PI) / 180;
        const largeArc = num() !== 0;
        const sweep = num() !== 0;
        const ex = ox + num();
        const ey = oy + num();
        for (const point of arcPoints(x, y, rx, ry, rotation, largeArc, sweep, ex, ey)) {
          ring.push(point);
        }
        x = ex;
        y = ey;
        control = null;
        break;
      }
      case 'Z':
        [x, y] = start;
        finish();
        control = null;
        break;
      default:
        i++;
    }
  }
  finish();
  return rings;
}

/** A detached SVG path, to measure path data by (`null` off the DOM) */
let measuringPath: SVGPathElement | null = null;

/** A detached SVG path of path data `d`, to measure it by (`null` off the DOM) */
function measuring(d: string) {
  if (typeof document === 'undefined') return null;
  measuringPath ??= document.createElementNS('http://www.w3.org/2000/svg', 'path');
  measuringPath.setAttribute('d', d);
  return measuringPath;
}

/** The length of SVG path data `d`, in its units (`0` off the DOM, or for data it can't read) */
export function pathDataLength(d: string) {
  try {
    return measuring(d)?.getTotalLength() ?? 0;
  } catch {
    return 0;
  }
}

/**
 * `text`'s letters along SVG path data `d`, as an SVG `textPath` lays them: from `offset` (pixels,
 * or a percentage of the path's length, ex. `'50%'`) by `anchor`, each at the middle of its advance
 * (as `measure` gives the width of the text up to it) and turned the way the path runs there, moved
 * `dy` pixels off it.  Letters past the path's ends are left out.
 */
export function glyphsAlongPath(
  d: string,
  text: string,
  {
    offset = 0,
    anchor = 'start',
    dy = 0,
    measure,
  }: {
    offset?: number | string;
    anchor?: 'start' | 'middle' | 'end';
    dy?: number;
    measure: (text: string) => number;
  }
): { text: string; x: number; y: number; angle: number }[] {
  const path = text ? measuring(d) : null;
  if (!path) return [];
  let total: number;
  try {
    total = path.getTotalLength();
  } catch {
    return [];
  }
  const start =
    (typeof offset === 'string' && offset.trim().endsWith('%')
      ? (parseFloat(offset) / 100) * total
      : Number(offset) || 0) -
    measure(text) * (anchor === 'middle' ? 0.5 : anchor === 'end' ? 1 : 0);

  const glyphs: { text: string; x: number; y: number; angle: number }[] = [];
  const letters = [...text];
  let before = 0;
  let prefix = '';
  for (const letter of letters) {
    prefix += letter;
    const after = measure(prefix);
    const at = start + (before + after) / 2;
    before = after;
    if (!letter.trim() || at < 0 || at > total) continue;
    const point = path.getPointAtLength(at);
    // Its direction from just either side of it
    const a = path.getPointAtLength(Math.max(0, at - 0.5));
    const b = path.getPointAtLength(Math.min(total, at + 0.5));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    glyphs.push({
      text: letter,
      x: point.x - Math.sin(angle) * dy,
      y: point.y + Math.cos(angle) * dy,
      angle,
    });
  }
  return glyphs;
}
