/**
 * Map tiles on a projection other than Web Mercator (which they're drawn in), so bent: ex. around
 * an orthographic globe.  Loaded only by charts drawing them on one.
 */
import {
  geoPath,
  type GeoContext,
  type GeoGeometryObjects,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';

import { mapLocator } from './mapLocator.js';
import type { VectorTileFeature } from './vectorTile.js';

export type WarpTile = [x: number, y: number, z: number];

/** The part of the chart to cover, in its plot area's pixels */
export type WarpArea = { x: number; y: number; width: number; height: number };

/** What a path is drawn onto: a canvas, or a `Path2D` */
export type PathTarget = Pick<GeoContext, 'moveTo' | 'lineTo'>;

const degrees = 180 / Math.PI;

/** Where a latitude is down Web Mercator's square world, as a share of it (past it, near a pole) */
function mercatorRow(latitude: number) {
  const sin = Math.sin(latitude / degrees);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

/** The latitude of a share of the way down it: a pole's, at its edges, so tiles reach on to them */
function rowLatitude(v: number) {
  if (v <= 0) return 90;
  if (v >= 1) return -90;
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * degrees;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Pixels between the points of the map looked up, those between them found from them */
const step = 8;

/** A tile's image, as pixels to read */
export type TilePixels = { data: Uint8ClampedArray; width: number; height: number };

export class MapWarp {
  readonly projection: GeoProjection;
  #map: ReturnType<typeof mapLocator>;
  /** Pixels across the world, where the projection doesn't shrink it */
  readonly world: number;

  constructor(projection: GeoProjection) {
    this.projection = projection;
    this.#map = mapLocator(projection);
    this.world = projection.scale() * 2 * Math.PI;
  }

  /** Where a place of the world (as shares of it across and down) is on the map, if it's shown */
  place(u: number, v: number): [x: number, y: number] | null {
    const longitude = u * 360 - 180;
    const latitude = rowLatitude(v);
    return this.#map.inReach(longitude, latitude) ? this.projection([longitude, latitude]) : null;
  }

  /** Where in the world a point of the map is, as shares of it across and down */
  locate(x: number, y: number, error?: number): [u: number, v: number] | null {
    const place = this.#map.locate(x, y, error);
    if (!place) return null;
    return [clamp((place[0] + 180) / 360, 0, 1 - 1e-9), clamp(mercatorRow(place[1]), 0, 1 - 1e-9)];
  }

  /**
   * Finds the tile a place of the world is in: as deep as is nearest `tileSize` pixels across, so
   * coarser towards the poles, where Web Mercator draws the world larger than it is
   */
  tileAt({ tileSize, zoomDelta = 0, minZoom = 0, maxZoom = Infinity }: WarpTileOptions) {
    const zoom = Math.log2(this.world / tileSize) + zoomDelta;
    const deepest = Math.min(maxZoom, Math.max(minZoom, Math.round(zoom)));
    /** How deep each row of the zoom above is split */
    const splits = new Map<number, boolean>();
    return (u: number, v: number): WarpTile => {
      let z = 0;
      for (; z < deepest; z++) {
        if (z < minZoom) continue;
        const n = 2 ** z;
        const row = Math.floor(v * n);
        const key = n + row;
        let split = splits.get(key);
        if (split === undefined) {
          // Where in it the world is largest: nearest the equator
          const latitude = rowLatitude(clamp(0.5, row / n, (row + 1) / n));
          split = zoom + Math.log2(Math.cos(latitude / degrees)) >= z + 0.5;
          splits.set(key, split);
        }
        if (!split) break;
      }
      const n = 2 ** z;
      return [Math.floor(u * n), Math.floor(v * n), z];
    };
  }

  /** The tiles covering part of the chart */
  tiles(area: WarpArea, options: WarpTileOptions): WarpTile[] {
    const tileAt = this.tileAt(options);
    const found = new Map<string, WarpTile>();
    for (let y = 0; y <= area.height + step; y += step) {
      for (let x = 0; x <= area.width + step; x += step) {
        // (Just inside a globe's edge, for a point just past it)
        const place = this.locate(
          area.x + Math.min(x, area.width),
          area.y + Math.min(y, area.height),
          step
        );
        if (!place) continue;
        const tile = tileAt(place[0], place[1]);
        found.set(tile.join('/'), tile);
      }
    }
    return [...found.values()];
  }

  /**
   * Draw image tiles onto `buffer`, sized `resolution` pixels to each of the chart's.  `pixelsOf`
   * gives a tile's image and where in the world it is (its own, or an ancestor's standing in for it).
   */
  drawImages(
    buffer: HTMLCanvasElement,
    area: WarpArea,
    resolution: number,
    options: WarpTileOptions,
    pixelsOf: (tile: WarpTile) => { pixels: TilePixels; tile: WarpTile } | null
  ) {
    const width = Math.max(1, Math.round(area.width * resolution));
    const height = Math.max(1, Math.round(area.height * resolution));
    buffer.width = width;
    buffer.height = height;
    const context = buffer.getContext('2d');
    if (!context) return;
    const output = context.createImageData(width, height);
    const { data: out } = output;
    const tileAt = this.tileAt(options);

    /** A tile's image, and the pixel of it at a place of the world: `u * k - left`, `v * k - top` */
    type Source = {
      data: Uint8ClampedArray;
      w: number;
      h: number;
      kx: number;
      ky: number;
      left: number;
      top: number;
    };
    const sources = new Map<string, Source | null>();
    // The tile of the last pixel, as the next is nearly always in it too
    let source: Source | null = null;
    let [u0, u1, v0, v1] = [1, 0, 1, 0];
    const paint = (px: number, py: number, uAt: number, v: number) => {
      const u = uAt >= 1 ? uAt - 1 : uAt < 0 ? uAt + 1 : uAt;
      if (!(u >= u0 && u < u1 && v >= v0 && v < v1)) {
        const tile = tileAt(u, v);
        const key = tile.join('/');
        const n = 2 ** tile[2];
        [u0, u1] = [tile[0] / n, (tile[0] + 1) / n];
        [v0, v1] = [tile[1] / n, (tile[1] + 1) / n];
        const known = sources.get(key);
        if (known === undefined) {
          const found = pixelsOf(tile);
          source = null;
          if (found) {
            const { data, width: w, height: h } = found.pixels;
            const [x, y, z] = found.tile;
            const kx = w * 2 ** z;
            const ky = h * 2 ** z;
            source = { data, w, h, kx, ky, left: x * w + 0.5, top: y * h + 0.5 };
          }
          sources.set(key, source);
        } else source = known;
      }
      if (!source) return;
      // Blended from the four pixels around it
      const { data, w, h } = source;
      const sx = clamp(u * source.kx - source.left, 0, w - 1);
      const sy = clamp(v * source.ky - source.top, 0, h - 1);
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const a = (y0 * w + x0) * 4;
      const b = x0 + 1 < w ? a + 4 : a;
      const down = y0 + 1 < h ? w * 4 : 0;
      const c = a + down;
      const d = b + down;
      const wa = (1 - fx) * (1 - fy);
      const wb = fx * (1 - fy);
      const wc = (1 - fx) * fy;
      const wd = fx * fy;
      const o = (py * width + px) * 4;
      out[o] = data[a] * wa + data[b] * wb + data[c] * wc + data[d] * wd;
      out[o + 1] = data[a + 1] * wa + data[b + 1] * wb + data[c + 1] * wc + data[d + 1] * wd;
      out[o + 2] = data[a + 2] * wa + data[b + 2] * wb + data[c + 2] * wc + data[d + 2] * wd;
      out[o + 3] = data[a + 3] * wa + data[b + 3] * wb + data[c + 3] * wc + data[d + 3] * wd;
    };

    /** Where the middle of a pixel is, or just past the map's edge (which is then cut to it) */
    const at = (px: number, py: number) =>
      this.locate(area.x + (px + 0.5) / resolution, area.y + (py + 0.5) / resolution, 1.5);
    const imageWidth = this.world * resolution;

    // Looked up at the corners of squares: between them, straight lines are near enough.  Where they
    // aren't (at a globe's edge, or near a pole), split in four, to single pixels if need be
    type Corner = [u: number, v: number] | null;
    const square = (left: number, top: number, size: number, corners: Corner[]) => {
      if (left >= width || top >= height) return;
      const [a, b, c, d] = corners;
      if (size === 1) {
        if (a) paint(left, top, a[0], a[1]);
        return;
      }
      if (!a && !b && !c && !d) return;
      const half = size / 2;
      const middle = at(left + half, top + half);
      if (a && b && c && d && middle) {
        // Over the antimeridian, on from the world's right edge to its left
        const near = (u: number) => u + Math.round(middle[0] - u);
        const [ua, ub, uc, ud] = [near(a[0]), near(b[0]), near(c[0]), near(d[0])];
        const [va, vb, vc, vd] = [a[1], b[1], c[1], d[1]];
        // Half a pixel off is near enough: of the map's, however many of the tiles' that is
        const us = Math.max(size / imageWidth, Math.abs(ub - ua) + Math.abs(uc - ua));
        const vs = Math.max(size / imageWidth, Math.abs(vb - va) + Math.abs(vc - va));
        if (
          Math.abs((ua + ub + uc + ud) / 4 - middle[0]) * size < us / 2 &&
          Math.abs((va + vb + vc + vd) / 4 - middle[1]) * size < vs / 2
        ) {
          const bottom = Math.min(height, top + size);
          const right = Math.min(width, left + size);
          for (let py = top; py < bottom; py++) {
            const t = (py - top) / size;
            let u = ua + (uc - ua) * t;
            let v = va + (vc - va) * t;
            const du = (ub + (ud - ub) * t - u) / size;
            const dv = (vb + (vd - vb) * t - v) / size;
            for (let px = left; px < right; px++) {
              paint(px, py, u, v);
              u += du;
              v += dv;
            }
          }
          return;
        }
      }
      const above = at(left + half, top);
      const before = at(left, top + half);
      const after = at(left + size, top + half);
      const below = at(left + half, top + size);
      square(left, top, half, [a, above, before, middle]);
      square(left + half, top, half, [above, b, middle, after]);
      square(left, top + half, half, [before, middle, c, below]);
      square(left + half, top + half, half, [middle, after, below, d]);
    };
    // (A power of two, to split evenly)
    const cell = resolution > 1 ? step * 2 : step;
    const row = (py: number) => {
      const corners: Corner[] = [];
      for (let px = 0; px < width + cell; px += cell) corners.push(at(px, py));
      return corners;
    };
    let upper = row(0);
    for (let top = 0; top < height; top += cell) {
      const lower = row(top + cell);
      for (let i = 0; i < upper.length - 1; i++)
        square(i * cell, top, cell, [upper[i], upper[i + 1], lower[i], lower[i + 1]]);
      upper = lower;
    }
    context.putImageData(output, 0, 0);
  }

  /** Vector tile features as shapes to draw with `path` */
  readonly shapes = warpShapes;

  /** Draw geometry through the projection: onto `context`, else as an SVG path's `d` */
  path(object: GeoPermissibleObjects, context: PathTarget): void;
  path(object: GeoPermissibleObjects): string;
  path(object: GeoPermissibleObjects, context?: PathTarget) {
    if (!context) return geoPath(this.projection)(object) ?? '';
    // Areas are filled (or cut to), closing them, so closing each here would only take longer
    const target = {
      moveTo: (x: number, y: number) => context.moveTo(x, y),
      lineTo: (x: number, y: number) => context.lineTo(x, y),
      closePath: () => {},
    };
    geoPath(this.projection, target as unknown as GeoContext)(object);
  }

  /** Draw `shapes`' areas, to fill: onto `context`, else as an SVG path's `d` */
  fill(areas: GeoGeometryObjects[], context: PathTarget): void;
  fill(areas: GeoGeometryObjects[]): string;
  fill(areas: GeoGeometryObjects[], context?: PathTarget) {
    const edge = this.#edge;
    if (!edge) {
      const all = { type: 'GeometryCollection' as const, geometries: areas };
      return context ? this.path(all, context) : this.path(all);
    }
    let d = '';
    const target = context ?? {
      moveTo: (x: number, y: number) => (d += `M${x.toFixed(2)},${y.toFixed(2)}`),
      lineTo: (x: number, y: number) => (d += `L${x.toFixed(2)},${y.toFixed(2)}`),
    };
    for (const area of areas) {
      if (area.type !== 'Polygon') continue;
      for (const ring of area.coordinates) edge.ring(ring as [number, number][], target);
    }
    if (!context) return d;
  }

  /**
   * Cuts areas at a globe's edge by sliding what's past it onto the edge, where it encloses
   * nothing.  (d3 cuts there by pairing up where an outline crosses it.  Where one crosses twice at
   * the same point, as outlines cut to a tile do running back along its side, it can pair them
   * wrongly and fill the rest of the globe instead.)  Only for areas of less than a quarter of the
   * way around, as tiles' are, on a projection showing half the globe or less.
   */
  get #edge() {
    const { projection } = this;
    const clipAngle = projection.clipAngle?.();
    // (d3's orthographic is at a hair past 90°)
    if (!clipAngle || clipAngle > 90.001) return null;
    const [yaw, pitch] = projection.rotate();
    const [sinLon, cosLon] = [Math.sin(-yaw / degrees), Math.cos(-yaw / degrees)];
    const [sinLat, cosLat] = [Math.sin(-pitch / degrees), Math.cos(-pitch / degrees)];
    const reach = Math.cos(clipAngle / degrees);
    const away = Math.sin(clipAngle / degrees);

    /** Longitude and latitude as how far towards the middle of the map, and east and north of it */
    const turned = ([longitude, latitude]: [number, number]): [number, number, number] => {
      const cos = Math.cos(latitude / degrees);
      const x = cos * Math.cos(longitude / degrees);
      const y = cos * Math.sin(longitude / degrees);
      const z = Math.sin(latitude / degrees);
      const out = x * cosLon + y * sinLon;
      return [out * cosLat + z * sinLat, y * cosLon - x * sinLon, z * cosLat - out * sinLat];
    };
    /** Where the edge is drawn, in a direction from the middle of the map */
    const edgeAt = (direction: number) => {
      const [east, north] = [Math.cos(direction) * away, Math.sin(direction) * away];
      const out = reach * cosLat - north * sinLat;
      const x = out * cosLon - east * sinLon;
      const y = out * sinLon + east * cosLon;
      const z = reach * sinLat + north * cosLat;
      return projection([Math.atan2(y, x) * degrees, Math.asin(clamp(z, -1, 1)) * degrees]);
    };

    return {
      ring(ring: [number, number][], target: PathTarget) {
        const points = ring.map(turned);
        if (!points.some(([near]) => near > reach)) return;
        let started = false;
        const draw = (point: [number, number] | null) => {
          if (!point) return;
          if (started) target.lineTo(point[0], point[1]);
          else target.moveTo(point[0], point[1]);
          started = true;
        };
        /** The direction it's at on the edge, when it's there */
        let at: number | null = null;
        const slideTo = (direction: number) => {
          if (at !== null) {
            // The short way around, along the edge's curve
            const turn = Math.atan2(Math.sin(direction - at), Math.cos(direction - at));
            const steps = Math.ceil(Math.abs(turn) / 0.05);
            for (let i = 1; i < steps; i++) draw(edgeAt(at + (turn * i) / steps));
          }
          draw(edgeAt(direction));
          at = direction;
        };
        for (let i = 0; i < points.length; i++) {
          const [near, east, north] = points[i];
          const shown = near > reach;
          if (i) {
            const [lastNear, lastEast, lastNorth] = points[i - 1];
            if (lastNear > reach !== shown) {
              const t = (lastNear - reach) / (lastNear - near);
              slideTo(
                Math.atan2(lastNorth + (north - lastNorth) * t, lastEast + (east - lastEast) * t)
              );
            }
          }
          if (shown) {
            draw(projection(ring[i]));
            at = null;
          } else slideTo(Math.atan2(north, east));
        }
      },
    };
  }
}

export type WarpTileOptions = {
  tileSize: number;
  zoomDelta?: number;
  minZoom?: number;
  maxZoom?: number;
};

/** Features' shapes on the globe: what to fill, and what to stroke (not where a tile cuts them) */
export type WarpShapes = { areas: GeoGeometryObjects[]; lines: GeoGeometryObjects[] };

/**
 * Vector tile features drawn alike as shapes on the globe, cut to their tile: neighbors repeat
 * those past its edges.  `view` is the part of the tile to draw, as shares of it.
 */
export function warpShapes(
  features: VectorTileFeature[],
  { tile, extent, view: [u, v, size] }: { tile: WarpTile; extent: number; view: number[] }
): WarpShapes {
  const [x, y, z] = tile;
  const n = 2 ** z * extent;
  const [left, top] = [u * extent, v * extent];
  const [right, bottom] = [left + size * extent, top + size * extent];
  // Finer than shows at the size they're drawn is left out: there's much of it, over a whole globe
  const fine = (size * extent) / 1024;
  // A straight line on Web Mercator isn't on the globe: long ones placed at points along them
  const long = (size * extent) / 16;

  const place = (px: number, py: number, area: boolean): [number, number] => {
    const row = (y * extent + py) / n;
    return [
      clamp(((x * extent + px) / n) * 360 - 180, -180, 180),
      // (Areas on to the poles, which Web Mercator stops short of)
      rowLatitude(area ? row : clamp(row, 1e-9, 1 - 1e-9)),
    ];
  };
  const placeAll = (points: number[], area: boolean) => {
    const placed = [place(points[0], points[1], area)];
    let [lastX, lastY] = points;
    for (let i = 2; i < points.length; i += 2) {
      const [toX, toY] = [points[i], points[i + 1]];
      const [dx, dy] = [toX - lastX, toY - lastY];
      const length = Math.hypot(dx, dy);
      // Along the tile's edge, at the same points as the tile past it, so they meet exactly
      const onRow = toY === top || toY === bottom;
      const onColumn = toX === left || toX === right;
      const across = dy === 0 && onRow;
      if (area && length && (across || (dx === 0 && onColumn))) {
        const from = across ? lastX : lastY;
        const to = across ? toX : toY;
        const way = Math.sign(to - from);
        let k = (way > 0 ? Math.floor(from / long) : Math.ceil(from / long)) + way;
        for (; (to - k * long) * way > 0; k += way)
          placed.push(across ? place(k * long, toY, area) : place(toX, k * long, area));
        placed.push(place(toX, toY, area));
        [lastX, lastY] = [toX, toY];
        continue;
      }
      if (length < fine && !onRow && !onColumn && i < points.length - 2) continue;
      const parts = Math.max(1, Math.ceil(length / long));
      for (let k = 1; k <= parts; k++)
        placed.push(place(lastX + (dx * k) / parts, lastY + (dy * k) / parts, area));
      [lastX, lastY] = [toX, toY];
    }
    return placed;
  };

  const areas: GeoGeometryObjects[] = [];
  const lines: GeoGeometryObjects[] = [];
  const box: Box = [left, top, right, bottom];
  for (const feature of features) {
    if (feature.type === 'Point') continue;
    /** Its polygon's outside ring's sign, and the polygon its holes go in */
    let outside = 0;
    let polygon: [number, number][][] | null = null;
    for (const part of feature.geometry) {
      for (const line of cutLine(part, box)) {
        if (line.length >= 4)
          lines.push({ type: 'LineString', coordinates: placeAll(line, false) });
      }
      if (feature.type !== 'Polygon') continue;
      const sign = Math.sign(ringArea(part));
      if (!sign) continue;
      outside ||= sign;
      const hole = sign !== outside;
      if (!hole) polygon = null;
      const ring = cutRing(part, box);
      const area = ringArea(ring);
      if (Math.abs(area) < fine * fine) continue;
      const placed = placeAll(ring, true);
      if (placed.length < 4) continue;
      // Clockwise outside and counterclockwise holes, else it's the rest of the globe
      if (area > 0 === hole) placed.reverse();
      if (!hole) {
        polygon = [placed];
        areas.push({ type: 'Polygon', coordinates: polygon });
      } else polygon?.push(placed);
    }
  }
  return { areas, lines };
}

type Box = [left: number, top: number, right: number, bottom: number];

/** A ring's area, positive when clockwise (`y` being down) */
function ringArea(ring: number[]) {
  let area = 0;
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
  }
  return area / 2;
}

/** A ring's part within a box, closed */
function cutRing(ring: number[], box: Box): number[] {
  let points = ring;
  for (let side = 0; side < 4 && points.length; side++) {
    const axis = side % 2;
    const edge = box[side];
    const inside = (i: number) => (side < 2 ? points[i + axis] >= edge : points[i + axis] <= edge);
    const cut: number[] = [];
    const n = points.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + n - 2) % n;
      if (inside(i) !== inside(j)) {
        const t = (edge - points[j + axis]) / (points[i + axis] - points[j + axis]);
        const other = points[j + 1 - axis] + t * (points[i + 1 - axis] - points[j + 1 - axis]);
        if (axis) cut.push(other, edge);
        else cut.push(edge, other);
      }
      if (inside(i)) cut.push(points[i], points[i + 1]);
    }
    points = cut;
  }
  const n = points.length;
  if (n && (points[0] !== points[n - 2] || points[1] !== points[n - 1]))
    points = [...points, points[0], points[1]];
  return points;
}

/** A line's parts within a box */
function cutLine(line: number[], [left, top, right, bottom]: Box): number[][] {
  const parts: number[][] = [];
  let part: number[] | null = null;
  for (let i = 2; i < line.length; i += 2) {
    const [ax, ay, bx, by] = [line[i - 2], line[i - 1], line[i], line[i + 1]];
    const [dx, dy] = [bx - ax, by - ay];
    let [from, to] = [0, 1];
    for (const [d, room] of [
      [-dx, ax - left],
      [dx, right - ax],
      [-dy, ay - top],
      [dy, bottom - ay],
    ]) {
      if (d === 0) {
        if (room < 0) to = -1;
      } else if (d < 0) from = Math.max(from, room / d);
      else to = Math.min(to, room / d);
    }
    if (from > to) {
      part = null;
      continue;
    }
    if (!part || from > 0) parts.push((part = [ax + from * dx, ay + from * dy]));
    part.push(ax + to * dx, ay + to * dy);
    if (to < 1) part = null;
  }
  return parts;
}
