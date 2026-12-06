import { clsx } from 'clsx';

import { getChartContext } from '$lib/contexts/chart.js';
import { resolveColorProp, type ColorProp } from '$lib/utils/dataProp.js';
import { fontsLoaded } from '$lib/utils/fonts.svelte.js';
import { occlude } from '$lib/utils/occlusion.js';
import { getTextRect, getTextStyle } from '$lib/utils/string.js';
import type { VectorTileFeature } from '$lib/utils/vectorTile.js';
import { getGeoTileContext } from '../GeoTile/GeoTileContext.js';

export type { VectorTileFeature };

export type GeoTileLabelsPropsWithoutHTML = {
  /**
   * The tiles' source layer(s) whose points to label (ex. OpenMapTiles' `'place'`, Shortbread's
   * `'place_labels'`), else all of them
   */
  layer?: string | string[];
  /** Which of their points to label (ex. `(f) => f.properties.class === 'city'`) */
  filter?: (feature: VectorTileFeature) => boolean;
  /**
   * Each label's text: a property of the feature or a function of it (none for a feature without
   * one)
   *
   * @default 'name'
   */
  value?: string | ((feature: VectorTileFeature) => string | number | null | undefined);
  /**
   * Which labels win where they'd overlap: a property of the feature or a function of it, higher
   * first.  By default, a lower `rank` first (OpenMapTiles), else a larger `population`
   * (Shortbread), else as the tiles list them.
   */
  priority?: string | ((feature: VectorTileFeature) => number);
  /**
   * Leave out labels overlapping one placed before (by `priority`).  Pass an object to keep more
   * room between them (ex. `{ padding: 8 }`).
   *
   * @default true
   */
  occlude?: boolean | { padding?: number };
  /** Text color: a CSS color, or a data key / function of the feature run through the color scale */
  fill?: ColorProp<VectorTileFeature>;
  /** Halo color (behind the text), as `fill` takes one */
  stroke?: ColorProp<VectorTileFeature>;
  /** Halo width in pixels */
  strokeWidth?: number;
  /** Text size in pixels (or a CSS size) */
  fontSize?: number | string;
  opacity?: number;
  /** CSS classes to style the text by (ex. `font-semibold fill-blue-800`), where its props don't say */
  class?: string;
};

export type GeoTileLabelsProps = GeoTileLabelsPropsWithoutHTML;

/** A label placed on screen */
export type GeoTileLabel = {
  /** The same for the same point however the map moves (or which tile it's from), to key it by */
  key: string;
  value: string;
  /** Where its point is, in the chart's plot area pixels */
  x: number;
  y: number;
  fill?: string;
  stroke?: string;
  feature: VectorTileFeature;
};

/** OpenMapTiles' `rank` (lower first), else Shortbread's `population` (larger first) */
function defaultPriority(feature: VectorTileFeature) {
  const { rank, population } = feature.properties;
  if (typeof rank === 'number') return -rank;
  if (typeof population === 'number') return population;
  return 0;
}

/**
 * A `GeoTileLabels`' labels: the points of the tiles drawn (each in its own tile's square, as
 * neighbors repeat those near their edges), placed on screen, those overlapping a higher priority
 * one left out
 */
export class GeoTileLabelsState {
  #props: () => GeoTileLabelsProps;
  #ctx = getChartContext();
  #geoTile = getGeoTileContext();

  constructor(props: () => GeoTileLabelsProps) {
    this.#props = props;
    if (!this.#geoTile) {
      console.warn('GeoTileLabels: draw it in a `GeoTile` with a vector `format` (ex. `"mvt"`)');
    }
  }

  /** The class the labels draw with (and are measured in) */
  readonly className = $derived.by(() => clsx('lc-geo-tile-labels-text', this.#props().class));

  /**
   * The font the labels render in, to measure them: read again only as what decides it changes
   * (the class and size, the chart's width for a responsive class, web fonts loading)
   */
  #style = $derived.by(() => {
    fontsLoaded();
    void this.#ctx.containerWidth;
    return getTextStyle(
      this.#ctx.containerRef,
      clsx('lc-text', this.className),
      this.#props().fontSize
    );
  });

  readonly labels = $derived.by((): GeoTileLabel[] => {
    const { layer, filter, value = 'name', priority, occlude: occludeProp = true } = this.#props();
    const { fill, stroke } = this.#props();
    const cScale = this.#ctx.cScale;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const width = this.#ctx.width;
    const height = this.#ctx.height;

    const labels = new Map<string, GeoTileLabel>();
    for (const draw of this.#geoTile?.draws ?? []) {
      const [u, v, size] = draw.view;
      const [tx, ty, tz] = draw.tile;
      const { box } = draw;
      for (const name of names ?? Object.keys(draw.data)) {
        const tileLayer = draw.data[name];
        if (!tileLayer) continue;
        const extent = tileLayer.extent;
        for (const feature of tileLayer.features) {
          if (feature.type !== 'Point') continue;
          if (filter && !filter(feature)) continue;
          const text = textOf(feature);
          if (text == null || text === '') continue;
          for (const part of feature.geometry) {
            for (let i = 0; i < part.length; i += 2) {
              // As a share of the tile: only those in its own square (the part of it drawn)
              const px = part[i] / extent;
              const py = part[i + 1] / extent;
              if (px < u || px >= u + size || py < v || py >= v + size) continue;
              const x = box.x + ((px - u) / size) * box.width;
              const y = box.y + ((py - v) / size) * box.height;
              // (Centered on it, a label of a point off the plot area can't fit on it)
              if (x < 0 || x > width || y < 0 || y > height) continue;
              // Where it is in the world (a tile's share of it), the same from any tile's data
              const scale = 2 ** tz;
              const key = `${name}|${text}|${((tx + px) / scale).toFixed(6)},${((ty + py) / scale).toFixed(6)}`;
              if (labels.has(key)) continue;
              labels.set(key, {
                key,
                value: String(text),
                x,
                y,
                fill: resolveColorProp(fill, feature, cScale),
                stroke: resolveColorProp(stroke, feature, cScale),
                feature,
              });
            }
          }
        }
      }
    }

    // Those wholly in the plot area (not cut off at its edge), each measured once
    const style = this.#style;
    const rects = new Map<GeoTileLabel, ReturnType<typeof getTextRect>>();
    const inside: GeoTileLabel[] = [];
    for (const label of labels.values()) {
      const rect = getTextRect(label.value, label.x, label.y, {
        style,
        textAnchor: 'middle',
        verticalAnchor: 'middle',
      });
      if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height)
        continue;
      rects.set(label, rect);
      inside.push(label);
    }
    if (!occludeProp) return inside;

    const { padding = 2 } = occludeProp === true ? {} : occludeProp;
    const rank =
      priority == null
        ? defaultPriority
        : typeof priority === 'function'
          ? priority
          : (f: VectorTileFeature) => Number(f.properties[priority]) || 0;
    const order = new Map(inside.map((label, i) => [label, i]));
    // (Ties as the tiles list them)
    const kept = occlude(inside, (label) => rects.get(label)!, {
      priority: (label) => rank(label.feature),
      padding,
    });
    // In the order found (so the labels drawn keep their order as the map moves)
    return kept.sort((a, b) => order.get(a)! - order.get(b)!);
  });

  get chartCtx() {
    return this.#ctx;
  }
}
