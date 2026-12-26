import {
  decodeMvt,
  getCachedVectorTile,
  loadVectorTile,
  setCachedVectorTile,
  vectorTileFeatureAt,
  vectorTilePath,
  type VectorTileCoords,
  type VectorTileData,
  type VectorTileDecode,
  type VectorTileFeature,
  type VectorTileLayer,
} from 'layerchart/utils/vectorTile';

import { nextTurn } from './frameBudget.js';
import { LINE_CAP } from './tileLines.js';

// For the pointer to pick a tile's features (loaded with the code drawing them)
export { getCachedVectorTile, vectorTileFeatureAt };

/**
 * How a `GeoTileLayer` draws its features onto a vector tile's image, its colors already
 * resolved for a 2D canvas
 */
export type VectorTileStyle = {
  /**
   * The map style's layer it's drawn as, its look at other zooms (ex. its width as the map zooms,
   * for lines drawn as lines: see `vectorTileLines`)
   */
  id?: string;
  /** Where it's drawn among a look's styles, at any zoom (ex. a map style's layer's index) */
  order: number;
  /** The source layers it draws, else all of them */
  layers: string[] | null;
  filter?: (feature: VectorTileFeature) => boolean;
  /** A feature's fill (areas only) and stroke, as canvas colors (`null` for none) */
  paint: (
    feature: VectorTileFeature,
    kind: 'fill' | 'line'
  ) => { fill: string | null; stroke: string | null };
  /** In screen pixels */
  strokeWidth: number;
  /**
   * Screen pixels of gap along its lines' middles (drawn `strokeWidth` either side of it): drawn
   * onto the image even without `strokes`, as `vectorTileLines` can't leave a gap
   */
  strokeGap?: number;
  /** In screen pixels */
  dash: number[] | null;
  /** How its lines end @default 'round' */
  cap?: CanvasLineCap;
  fillOpacity: number;
  strokeOpacity: number;
};

/** How a vector tile's image is drawn: a background color (for a 2D canvas), then each style */
export type VectorTileLook = { styles: VectorTileStyle[]; background: string | null };

/** A part of a tile (its `u0` / `v0` corner and `size`, shares of it across), as `ancestor` gives */
export type TilePart = { u0: number; v0: number; size: number };

type StylePath = {
  kind: 'fill' | 'line';
  fill: string | null;
  stroke: string | null;
  features: VectorTileFeature[];
  /** Made as first drawn */
  path?: Path2D;
};

/** Paths built for a tile's layer, by style: kept while the layer is (ex. for its overzoomed parts) */
const built = new WeakMap<VectorTileLayer, WeakMap<VectorTileStyle, StylePath[]>>();

function pathsOf(layer: VectorTileLayer, style: VectorTileStyle) {
  let byStyle = built.get(layer);
  if (!byStyle) built.set(layer, (byStyle = new WeakMap()));
  let paths = byStyle.get(style);
  if (paths) return paths;
  // Features drawn alike as one path
  const groups = new Map<string, Omit<StylePath, 'path'> & { features: VectorTileFeature[] }>();
  for (const f of layer.features) {
    if (f.type === 'Point') continue;
    if (style.filter && !style.filter(f)) continue;
    const kind = f.type === 'Polygon' ? 'fill' : 'line';
    const { fill, stroke } = style.paint(f, kind);
    if (!fill && !stroke) continue;
    const key = `${kind}|${fill}|${stroke}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { kind, fill, stroke, features: [] }));
    group.features.push(f);
  }
  paths = [...groups.values()];
  byStyle.set(style, paths);
  return paths;
}

/**
 * Draw `part` of a vector tile (all of it, or a deeper tile's share of it, as sharp) onto a
 * canvas `pixels` across: its look's `background`, then each of its `styles` in order.
 * `lineScale` is the canvas pixels to a screen pixel, for strokes' widths and dashes.  Without
 * `strokes`, only its areas' fills (its lines drawn as lines over it, by `vectorTileLines`).
 */
export function drawVectorTile(
  data: VectorTileData,
  { styles, background }: VectorTileLook,
  part: TilePart,
  pixels: number,
  lineScale: number,
  strokes = true
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = pixels;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, pixels, pixels);
  }
  context.lineJoin = 'round';
  /** A layer for lines with a gap, their gap cut out of them there before they're drawn on */
  let gapLayer: CanvasRenderingContext2D | null = null;
  for (const style of styles) {
    context.lineCap = style.cap ?? 'round';
    const gap = style.strokeGap ?? 0;
    if (gap > 0) {
      gapLayer ??= layerOf(pixels);
      if (gapLayer) {
        drawGapLines(gapLayer, data, style, part, pixels, lineScale);
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalAlpha = style.strokeOpacity;
        context.drawImage(gapLayer.canvas, 0, 0);
        continue;
      }
    }
    for (const name of style.layers ?? Object.keys(data)) {
      const layer = data[name];
      if (!layer) continue;
      const paths = pathsOf(layer, style);
      if (!paths.length) continue;
      // The tile's units to the canvas's pixels
      const scale = pixels / (layer.extent * part.size);
      context.setTransform(
        scale,
        0,
        0,
        scale,
        -part.u0 * layer.extent * scale,
        -part.v0 * layer.extent * scale
      );
      context.lineWidth = (style.strokeWidth * lineScale) / scale;
      context.setLineDash(style.dash ? style.dash.map((d) => (d * lineScale) / scale) : []);
      for (const group of paths) {
        const { kind, fill, stroke } = group;
        const filled = kind === 'fill' && !!fill;
        const stroked = strokes && !!stroke && style.strokeWidth > 0;
        if (!filled && !stroked) continue;
        const path = (group.path ??= new Path2D(vectorTilePath(group.features)));
        if (filled) {
          context.globalAlpha = style.fillOpacity;
          context.fillStyle = fill;
          context.fill(path);
        }
        if (stroked) {
          context.globalAlpha = style.strokeOpacity;
          context.strokeStyle = stroke;
          context.stroke(path);
        }
      }
    }
  }
  return canvas;
}

/** A canvas `pixels` across to draw onto, cleared */
function layerOf(pixels: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = pixels;
  const context = canvas.getContext('2d');
  if (context) context.lineJoin = 'round';
  return context;
}

/** A style's lines either side of their gap, onto a cleared `layer` (opaque: see `strokeOpacity`) */
function drawGapLines(
  layer: CanvasRenderingContext2D,
  data: VectorTileData,
  style: VectorTileStyle,
  part: TilePart,
  pixels: number,
  lineScale: number
) {
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, pixels, pixels);
  layer.lineCap = style.cap ?? 'round';
  const gap = style.strokeGap ?? 0;
  for (const pass of ['lines', 'gaps'] as const) {
    layer.globalCompositeOperation = pass === 'gaps' ? 'destination-out' : 'source-over';
    for (const name of style.layers ?? Object.keys(data)) {
      const tileLayer = data[name];
      if (!tileLayer) continue;
      const paths = pathsOf(tileLayer, style);
      const scale = pixels / (tileLayer.extent * part.size);
      layer.setTransform(
        scale,
        0,
        0,
        scale,
        -part.u0 * tileLayer.extent * scale,
        -part.v0 * tileLayer.extent * scale
      );
      const width = pass === 'gaps' ? gap : gap + 2 * style.strokeWidth;
      layer.lineWidth = (width * lineScale) / scale;
      layer.setLineDash(
        pass === 'lines' && style.dash ? style.dash.map((d) => (d * lineScale) / scale) : []
      );
      for (const group of paths) {
        if (!group.stroke) continue;
        const path = (group.path ??= new Path2D(vectorTilePath(group.features)));
        layer.strokeStyle = pass === 'gaps' ? '#000' : group.stroke;
        layer.stroke(path);
      }
    }
  }
}

/** Tiles loading, by URL: one request for the deeper tiles drawn from one */
const loading = new Map<string, Promise<VectorTileData>>();

/** Load a vector tile, or take it from those loaded before (shared with the core `GeoTile`'s) */
export async function loadVectorTileData(
  url: string,
  tile: VectorTileCoords,
  format: 'mvt' | VectorTileDecode
) {
  const data = getCachedVectorTile(url);
  if (data) return data;
  let promise = loading.get(url);
  if (!promise) {
    const decode = typeof format === 'function' ? format : decodeMvt;
    // Decoded in its turn (see `nextTurn`), a dozen arriving at once taking several frames
    promise = loadVectorTile(url, tile, (bytes, at) => nextTurn().then(() => decode(bytes, at)))
      .then((data) => {
        setCachedVectorTile(url, data);
        return data;
      })
      .finally(() => loading.delete(url));
    loading.set(url, promise);
  }
  return promise;
}

/** Load a vector tile (as `loadVectorTileData`) and draw `part` of it, as `drawVectorTile` does */
export async function loadVectorTileImage(
  url: string,
  tile: VectorTileCoords,
  format: 'mvt' | VectorTileDecode,
  look: VectorTileLook,
  part: TilePart,
  pixels: number,
  lineScale: number,
  strokes = true
) {
  const data = await loadVectorTileData(url, tile, format);
  return drawVectorTile(data, look, part, pixels, lineScale, strokes);
}

/**
 * A style's strokes across part of a tile, as line segments: each segment's ends as `[u, v]`
 * shares of the part across and down (`[u0, v0, u1, v1, ...]`), and their colors (linear RGB) and
 * alphas at each end, and how it ends there (as `setLineCaps` takes them; `null` with all round)
 */
export type VectorTileLines = {
  style: VectorTileStyle;
  segments: Float32Array;
  colors: Float32Array;
  alphas: Float32Array;
  caps: Float32Array | null;
  /**
   * For dashes, how far along its line each segment starts and ends, in shares of the part across:
   * from the line's own start, in the part or not, for its dashes to be where they are in others
   */
  distances: Float32Array | null;
};

/** Lines built for a tile, by style and part: kept while the tile is */
const linesBuilt = new WeakMap<
  VectorTileData,
  WeakMap<VectorTileStyle, Map<string, VectorTileLines | null>>
>();

/** An sRGB channel (0 to 1) as linear */
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A canvas color as `paint` gives it (`rgb(R G B / a)`, as `GeoTile` resolves them) */
function parseColor(value: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)/.exec(
    value
  );
  if (!m) return null;
  const alpha = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
  return [linear(+m[1] / 255), linear(+m[2] / 255), linear(+m[3] / 255), alpha];
}

/**
 * A style's strokes across `part` of a vector tile (its lines, and its areas' outlines), as line
 * segments to draw over its image drawn without them (`drawVectorTile` without `strokes`): so they
 * stay their width in pixels as the tile is enlarged, rather than growing with its image.  Their
 * alphas are their colors' (the style's `strokeOpacity` left to the lines' material).  `null`
 * without any.
 */
export function vectorTileLines(
  data: VectorTileData,
  style: VectorTileStyle,
  part: TilePart
): VectorTileLines | null {
  let byStyle = linesBuilt.get(data);
  if (!byStyle) linesBuilt.set(data, (byStyle = new WeakMap()));
  let byPart = byStyle.get(style);
  if (!byPart) byStyle.set(style, (byPart = new Map()));
  const partKey = `${part.u0}/${part.v0}/${part.size}`;
  const found = byPart.get(partKey);
  if (found !== undefined) return found;
  // (Drawn onto the image instead: see `strokeGap`)
  if ((style.strokeGap ?? 0) > 0) return null;

  const { u0, v0, size } = part;
  const segments: number[] = [];
  const colors: number[] = [];
  const alphas: number[] = [];
  // Its lines' own ends: where their segments join, or they're cut at the part's edge, round
  const cap = style.cap === 'butt' ? LINE_CAP.butt : style.cap === 'square' ? LINE_CAP.square : 0;
  const caps: number[] = [];
  const distances: number[] = [];
  /** How far along its line the next segment starts */
  let along = 0;
  for (const name of style.layers ?? Object.keys(data)) {
    const layer = data[name];
    if (!layer) continue;
    const extent = layer.extent;
    // Features stroked alike, as drawn onto the image (each feature painted once)
    for (const { kind, stroke, features } of pathsOf(layer, style)) {
      const color = stroke ? parseColor(stroke) : null;
      if (!color || color[3] <= 0) continue;
      const [r, g, b, alpha] = color;
      // Each segment, as much of it as is in the part, as shares of the part
      const add = (ax: number, ay: number, bx: number, by: number, first = false, last = false) => {
        const x0 = (ax / extent - u0) / size;
        const y0 = (ay / extent - v0) / size;
        const dx = (bx / extent - u0) / size - x0;
        const dy = (by / extent - v0) / size - y0;
        const length = Math.hypot(dx, dy);
        const start = along;
        along += length;
        let t0 = 0;
        let t1 = 1;
        for (const [p, q] of [
          [-dx, x0],
          [dx, 1 - x0],
          [-dy, y0],
          [dy, 1 - y0],
        ]) {
          if (p === 0) {
            if (q < 0) return;
          } else {
            const t = q / p;
            if (p < 0) t0 = Math.max(t0, t);
            else t1 = Math.min(t1, t);
          }
        }
        if (t0 >= t1) return;
        segments.push(x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy);
        colors.push(r, g, b, r, g, b);
        alphas.push(alpha, alpha);
        if (style.dash) distances.push(start + t0 * length, start + t1 * length);
        if (cap) caps.push(first && t0 === 0 ? cap : 0, last && t1 === 1 ? cap : 0);
      };
      for (const f of features) {
        for (const points of f.geometry) {
          const n = points.length;
          along = 0;
          for (let i = 0; i + 3 < n; i += 2)
            add(
              points[i],
              points[i + 1],
              points[i + 2],
              points[i + 3],
              kind === 'line' && i === 0,
              kind === 'line' && i + 4 >= n
            );
          // An area's ring, closed
          if (
            kind === 'fill' &&
            n >= 6 &&
            (points[0] !== points[n - 2] || points[1] !== points[n - 1])
          )
            add(points[n - 2], points[n - 1], points[0], points[1]);
        }
      }
    }
  }
  const result = segments.length
    ? {
        style,
        segments: new Float32Array(segments),
        colors: new Float32Array(colors),
        alphas: new Float32Array(alphas),
        caps: cap ? new Float32Array(caps) : null,
        distances: style.dash ? new Float32Array(distances) : null,
      }
    : null;
  byPart.set(partKey, result);
  return result;
}
