import { localPoint } from '@layerstack/utils';
import { getChartContext } from '$lib/contexts/chart.js';
import { isCSSColor, resolveColorProp, type ColorProp } from '$lib/utils/dataProp.js';
import {
  vectorTilePath,
  type VectorTileFeature,
  type VectorTileLayer,
} from '$lib/utils/vectorTile.js';
import { getGeoTileContext, type GeoTileDraw } from '../GeoTile/GeoTileContext.js';

export type { VectorTileFeature };

export type GeoTileLayerPropsWithoutHTML = {
  /** The tiles' source layer(s) to draw (ex. `'water'`), else all of them */
  layer?: string | string[];
  /** Which of their features to draw (ex. `(f) => f.properties.class === 'motorway'`) */
  filter?: (feature: VectorTileFeature) => boolean;
  /**
   * Areas' color: a CSS color, or a data key / function of the feature run through the chart's
   * color scale.  Lines aren't filled.
   */
  fill?: ColorProp<VectorTileFeature>;
  /** Lines' and areas' outline color, as `fill` takes one.  Lines are drawn without one too. */
  stroke?: ColorProp<VectorTileFeature>;
  /** Outline width in pixels, the same at any zoom */
  strokeWidth?: number;
  /** Dashes along lines and outlines, in pixels (ex. `'4 2'`), as SVG's `stroke-dasharray` */
  strokeDasharray?: string;
  fillOpacity?: number;
  strokeOpacity?: number;
  opacity?: number;
  /** CSS classes to style it by (ex. `fill-blue-200 stroke-blue-400`), where its props don't say */
  class?: string;
  /**
   * Show the chart's tooltip for the feature under the pointer (an area it's in, or a line near
   * it), with its `layer`, `type`, and `properties`
   */
  tooltip?: boolean;
  /** Called with the feature clicked (an area clicked in, or a line clicked near) */
  onclick?: (e: MouseEvent, feature: VectorTileFeature) => void;
};

export type GeoTileLayerProps = GeoTileLayerPropsWithoutHTML;

/** Features drawn alike, as one path in their tile's units */
export type GeoTileLayerPath = {
  kind: 'fill' | 'line';
  fill?: string;
  stroke?: string;
  d: string;
  /** Built on first drawn to a canvas */
  path2d?: Path2D;
};

/** One tile's paths for the layer, and where they go */
export type GeoTileLayerItem = Pick<GeoTileDraw, 'box' | 'view'> & {
  key: string;
  extent: number;
  paths: GeoTileLayerPath[];
};

/** A color prop's CSS color, when it's one (rather than a function, or a property to read) */
function literal(color: ColorProp<VectorTileFeature> | undefined) {
  return typeof color === 'string' && isCSSColor(color) ? color : undefined;
}

/** Whether a point is inside a feature's rings (holes and all, by the even-odd rule) */
function insideRings(rings: number[][], x: number, y: number) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [xi, yi, xj, yj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Whether a point is within `reach` of a feature's lines (or rings) */
function nearLines(parts: number[][], x: number, y: number, reach: number) {
  for (const part of parts) {
    for (let i = 2; i < part.length; i += 2) {
      const [ax, ay, bx, by] = [part[i - 2], part[i - 1], part[i], part[i + 1]];
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
      );
      if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= reach) return true;
    }
  }
  return false;
}

/** A `GeoTileLayer`'s paths in each tile drawn, built once per tile (and again as its props change) */
export class GeoTileLayerState {
  #props: () => GeoTileLayerProps;
  #ctx = getChartContext();
  #geoTile = getGeoTileContext();

  constructor(props: () => GeoTileLayerProps) {
    this.#props = props;
    if (!this.#geoTile) {
      console.warn('GeoTileLayer: draw it in a `GeoTile` with a vector `format` (ex. `"mvt"`)');
    }
  }

  /** `fill` as one color for every feature (not grouping them), if it's a CSS color */
  readonly fill = $derived.by(() => literal(this.#props().fill));
  /** `stroke` as one color for every feature (not grouping them), if it's a CSS color */
  readonly stroke = $derived.by(() => literal(this.#props().stroke));

  /**
   * Paths by tile layer, anew as the props they're built from change (but not a CSS color's,
   * applied to them as drawn: ex. a style's, changing with the zoom)
   */
  #cache = $derived.by(() => {
    const { filter, fill, stroke } = this.#props();
    void [filter, this.fill ? null : fill, this.stroke ? null : stroke, this.#ctx.cScale];
    return new WeakMap<VectorTileLayer, GeoTileLayerPath[]>();
  });

  #pathsOf(layer: VectorTileLayer): GeoTileLayerPath[] {
    const { filter } = this.#props();
    const fill = this.fill ? undefined : this.#props().fill;
    const stroke = this.stroke ? undefined : this.#props().stroke;
    const cScale = this.#ctx.cScale;
    const groups = new Map<
      string,
      {
        kind: GeoTileLayerPath['kind'];
        fill?: string;
        stroke?: string;
        features: VectorTileFeature[];
      }
    >();
    for (const f of layer.features) {
      if (f.type === 'Point') continue;
      if (filter && !filter(f)) continue;
      const kind = f.type === 'Polygon' ? 'fill' : 'line';
      const fillColor = kind === 'fill' ? resolveColorProp(fill, f, cScale) : undefined;
      const strokeColor = resolveColorProp(stroke, f, cScale);
      const key = `${kind}|${fillColor}|${strokeColor}`;
      let group = groups.get(key);
      if (!group) {
        group = { kind, fill: fillColor, stroke: strokeColor, features: [] };
        groups.set(key, group);
      }
      group.features.push(f);
    }
    const paths: GeoTileLayerPath[] = [];
    for (const { kind, fill, stroke, features } of groups.values()) {
      const d = vectorTilePath(features);
      if (d) paths.push({ kind, fill, stroke, d });
    }
    return paths;
  }

  readonly items = $derived.by(() => {
    const cache = this.#cache;
    const { layer } = this.#props();
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const items: GeoTileLayerItem[] = [];
    for (const draw of this.#geoTile?.draws ?? []) {
      for (const name of names ?? Object.keys(draw.data)) {
        const tileLayer = draw.data[name];
        if (!tileLayer) continue;
        let paths = cache.get(tileLayer);
        if (!paths) {
          paths = this.#pathsOf(tileLayer);
          cache.set(tileLayer, paths);
        }
        if (!paths.length) continue;
        items.push({
          key: `${draw.key}|${name}`,
          box: draw.box,
          view: draw.view,
          extent: tileLayer.extent,
          paths,
        });
      }
    }
    return items;
  });

  get chartCtx() {
    return this.#ctx;
  }

  /** Whether it answers the pointer (with `tooltip` or `onclick`) */
  get pointed() {
    const { tooltip, onclick } = this.#props();
    return !!(tooltip || onclick);
  }

  /**
   * The feature drawn under the pointer, if any: the one drawn last there (on top), an area it's
   * inside, or a line within a few pixels
   */
  featureAt(e: MouseEvent): VectorTileFeature | undefined {
    const container = this.#ctx.containerRef;
    if (!container) return undefined;
    const point = localPoint(e, container);
    if (!point) return undefined;
    const x = point.x - this.#ctx.padding.left;
    const y = point.y - this.#ctx.padding.top;
    const { layer, filter, strokeWidth = 1 } = this.#props();
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const draws = this.#geoTile?.draws ?? [];
    for (let d = draws.length - 1; d >= 0; d--) {
      const { box, view, data } = draws[d];
      if (x < box.x || x >= box.x + box.width || y < box.y || y >= box.y + box.height) continue;
      const [u, v, size] = view;
      const layers = names ?? Object.keys(data);
      for (let l = layers.length - 1; l >= 0; l--) {
        const tileLayer = data[layers[l]];
        if (!tileLayer) continue;
        const { extent, features } = tileLayer;
        // The pointer in the tile's units, and a line's reach (half its width, a few pixels at
        // least) in them
        const tx = (u + ((x - box.x) / box.width) * size) * extent;
        const ty = (v + ((y - box.y) / box.height) * size) * extent;
        const reach = Math.max(strokeWidth / 2, 3) * ((size * extent) / box.width);
        for (let i = features.length - 1; i >= 0; i--) {
          const f = features[i];
          if (f.type === 'Point' || (filter && !filter(f))) continue;
          if (f.type === 'Polygon' && insideRings(f.geometry, tx, ty)) return f;
          if (f.type === 'LineString' && nearLines(f.geometry, tx, ty, reach)) return f;
        }
      }
    }
    return undefined;
  }

  /** The tooltip and `onclick`, for the feature under the pointer */
  onpointermove = (e: PointerEvent) => {
    if (!this.#props().tooltip) return;
    const feature = this.featureAt(e);
    if (feature) this.#ctx.tooltip.show(e, feature);
    else this.#ctx.tooltip.hide();
  };

  onpointerleave = () => {
    if (this.#props().tooltip) this.#ctx.tooltip.hide();
  };

  onclick = (e: MouseEvent) => {
    const { onclick } = this.#props();
    if (!onclick) return;
    const feature = this.featureAt(e);
    if (feature) onclick(e, feature);
  };
}
