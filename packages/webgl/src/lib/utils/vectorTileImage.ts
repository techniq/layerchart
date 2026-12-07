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

// For the pointer to pick a tile's features (loaded with the code drawing them)
export { getCachedVectorTile, vectorTileFeatureAt };

/**
 * How a `GeoTileLayer` draws its features onto a vector tile's image, its colors already
 * resolved for a 2D canvas
 */
export type VectorTileStyle = {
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
  /** In screen pixels */
  dash: number[] | null;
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
  path: Path2D;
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
  paths = [];
  for (const { kind, fill, stroke, features } of groups.values()) {
    const d = vectorTilePath(features);
    if (d) paths.push({ kind, fill, stroke, path: new Path2D(d) });
  }
  byStyle.set(style, paths);
  return paths;
}

/**
 * Draw `part` of a vector tile (all of it, or a deeper tile's share of it, as sharp) onto a
 * canvas `pixels` across: its look's `background`, then each of its `styles` in order.
 * `lineScale` is the canvas pixels to a screen pixel, for strokes' widths and dashes.
 */
export function drawVectorTile(
  data: VectorTileData,
  { styles, background }: VectorTileLook,
  part: TilePart,
  pixels: number,
  lineScale: number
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
  context.lineCap = 'round';
  for (const style of styles) {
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
      for (const { kind, fill, stroke, path } of paths) {
        if (kind === 'fill' && fill) {
          context.globalAlpha = style.fillOpacity;
          context.fillStyle = fill;
          context.fill(path);
        }
        if (stroke && style.strokeWidth > 0) {
          context.globalAlpha = style.strokeOpacity;
          context.strokeStyle = stroke;
          context.stroke(path);
        }
      }
    }
  }
  return canvas;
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
    promise = loadVectorTile(url, tile, typeof format === 'function' ? format : decodeMvt)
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
  lineScale: number
) {
  const data = await loadVectorTileData(url, tile, format);
  return drawVectorTile(data, look, part, pixels, lineScale);
}
