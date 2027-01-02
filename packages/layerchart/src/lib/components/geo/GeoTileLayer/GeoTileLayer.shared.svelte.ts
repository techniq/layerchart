import { localPoint } from '@layerstack/utils';
import type { CanvasPick } from '$lib/contexts/canvas.js';
import { getChartContext } from '$lib/contexts/chart.js';
import { isCSSColor, resolveColorProp, type ColorProp } from '$lib/utils/dataProp.js';
import {
  vectorTileFeatureAt,
  vectorTilePath,
  type VectorTileFeature,
  type VectorTileLayer,
} from '$lib/utils/vectorTile.js';
import type { PathTarget, WarpShapes } from '$lib/utils/mapWarp.js';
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
  /**
   * Pixels of gap along the middle of each line, what's beneath showing through: drawn as two
   * lines `strokeWidth` wide either side of it (ex. a road's casing, or a tunnel's outline)
   */
  strokeGapWidth?: number;
  /** Dashes along lines and outlines, in pixels (ex. `'4 2'`), as SVG's `stroke-dasharray` */
  strokeDasharray?: string;
  /**
   * How lines (and their dashes) end, as SVG's `stroke-linecap`: rounded, so a road's pieces meet
   * without notches, or flat (ex. a bridge's casing, not to show past the bridge)
   * @default 'round'
   */
  strokeLinecap?: 'butt' | 'round' | 'square';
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

/** Features drawn alike, from every tile, on a projection the tiles are bent to */
export type GeoTileLayerWarpedPath = {
  kind: 'fill' | 'line';
  fill?: string;
  stroke?: string;
  /** Their areas, or (for lines, or areas' outlines) their lines: onto `context`, else an SVG path */
  draw(shape: 'areas' | 'lines', context: PathTarget): void;
  draw(shape: 'areas' | 'lines'): string;
};

/** One tile's paths for the layer, and where they go */
export type GeoTileLayerItem = Pick<GeoTileDraw, 'box' | 'shown' | 'view'> & {
  key: string;
  extent: number;
  paths: GeoTileLayerPath[];
};

/** Features drawn alike */
type Group = {
  kind: GeoTileLayerPath['kind'];
  fill?: string;
  stroke?: string;
  features: VectorTileFeature[];
};

/** A color prop's CSS color, when it's one (rather than a function, or a property to read) */
function literal(color: ColorProp<VectorTileFeature> | undefined) {
  return typeof color === 'string' && isCSSColor(color) ? color : undefined;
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

  /** The same, as shapes on the globe, by the tile (and part of it) they're in */
  #warpCache = $derived.by(() => {
    void this.#cache;
    return new WeakMap<VectorTileLayer, Map<string, (Group & { shapes: WarpShapes })[]>>();
  });

  #groupsOf(layer: VectorTileLayer): Group[] {
    const { filter } = this.#props();
    const fill = this.fill ? undefined : this.#props().fill;
    const stroke = this.stroke ? undefined : this.#props().stroke;
    const cScale = this.#ctx.cScale;
    const groups = new Map<string, Group>();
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
    return [...groups.values()];
  }

  #pathsOf(layer: VectorTileLayer): GeoTileLayerPath[] {
    const paths: GeoTileLayerPath[] = [];
    for (const { kind, fill, stroke, features } of this.#groupsOf(layer)) {
      const d = vectorTilePath(features);
      if (d) paths.push({ kind, fill, stroke, d });
    }
    return paths;
  }

  /**
   * On a projection the tiles are bent to, its paths across all of them (else `null`): one for
   * features drawn alike, so areas cut at tiles' edges meet without seams
   */
  readonly warped = $derived.by((): GeoTileLayerWarpedPath[] | null => {
    const warp = this.#geoTile?.warp;
    if (!warp) return null;
    const cache = this.#warpCache;
    const { layer } = this.#props();
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const paths = new Map<string, Omit<Group, 'features'> & { shapes: WarpShapes[] }>();
    for (const { data, tile, view } of this.#geoTile?.draws ?? []) {
      for (const name of names ?? Object.keys(data)) {
        const tileLayer = data[name];
        if (!tileLayer) continue;
        let byPart = cache.get(tileLayer);
        if (!byPart) cache.set(tileLayer, (byPart = new Map()));
        const part = `${tile.join('/')}|${view.join()}`;
        let groups = byPart.get(part);
        if (!groups) {
          const { extent } = tileLayer;
          groups = this.#groupsOf(tileLayer).map((group) => ({
            ...group,
            shapes: warp.shapes(group.features, { tile, extent, view }),
          }));
          byPart.set(part, groups);
        }
        for (const { kind, fill, stroke, shapes } of groups) {
          const key = `${name}|${kind}|${fill}|${stroke}`;
          const path = paths.get(key);
          if (path) path.shapes.push(shapes);
          else paths.set(key, { kind, fill, stroke, shapes: [shapes] });
        }
      }
    }
    return [...paths.values()].map(({ shapes, ...path }) => ({
      ...path,
      draw(shape: 'areas' | 'lines', context?: PathTarget) {
        const geometries = shapes.flatMap((tile) => tile[shape]);
        if (shape === 'areas')
          return (context ? warp.fill(geometries, context) : warp.fill(geometries)) as string;
        const all = { type: 'GeometryCollection' as const, geometries };
        return (context ? warp.path(all, context) : warp.path(all)) as string;
      },
    }));
  });

  readonly items = $derived.by(() => {
    if (this.#geoTile?.warp) return [];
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
          shown: draw.shown,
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
    return this.#featureAt(point.x - this.#ctx.padding.left, point.y - this.#ctx.padding.top);
  }

  #featureAt(x: number, y: number): VectorTileFeature | undefined {
    const { layer, filter, strokeWidth = 1 } = this.#props();
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const draws = this.#geoTile?.draws ?? [];
    const { warp, world } = this.#geoTile ?? {};
    const place = warp?.locate(x, y);
    if (warp && !place) return undefined;
    for (let d = draws.length - 1; d >= 0; d--) {
      const { box, shown, view, data, tile } = draws[d];
      const [u, v, size] = view;
      // How far across and down the tile it is, and how many of it across a pixel is
      let [across, down, pixel] = [0, 0, 0];
      if (place) {
        const n = 2 ** tile[2];
        [across, down, pixel] = [place[0] * n - tile[0], place[1] * n - tile[1], n / world!.size];
        if (across < u || across >= u + size || down < v || down >= v + size) continue;
      } else {
        if (x < shown.x || x >= shown.x + shown.width || y < box.y || y >= box.y + box.height)
          continue;
        across = u + ((x - box.x) / box.width) * size;
        down = v + ((y - box.y) / box.height) * size;
        pixel = size / box.width;
      }
      const layers = names ?? Object.keys(data);
      for (let l = layers.length - 1; l >= 0; l--) {
        const tileLayer = data[layers[l]];
        if (!tileLayer) continue;
        const { extent } = tileLayer;
        // The pointer in the tile's units, and a line's reach (half its width, a few pixels at
        // least) in them
        const reach = Math.max(strokeWidth / 2, 3) * pixel * extent;
        const feature = vectorTileFeatureAt(
          tileLayer,
          across * extent,
          down * extent,
          reach,
          filter
        );
        if (feature) return feature;
      }
    }
    return undefined;
  }

  /** The feature at a point of the plot area, and what the pointer does there */
  pick = (x: number, y: number): CanvasPick | undefined => {
    const { tooltip, onclick } = this.#props();
    const datum = this.pointed ? this.#featureAt(x, y) : undefined;
    if (!datum) return undefined;
    return { datum, tooltip: !!tooltip, onclick: onclick && ((e) => onclick(e, datum)) };
  };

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
