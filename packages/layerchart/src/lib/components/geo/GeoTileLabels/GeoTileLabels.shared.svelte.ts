import { clsx } from 'clsx';

import { getChartContext } from '$lib/contexts/chart.js';
import { resolveColorProp, type ColorProp } from '$lib/utils/dataProp.js';
import { fontsLoaded } from '$lib/utils/fonts.svelte.js';
import { LabelCollisions, type LabelCandidate } from '$lib/utils/labelCollisions.svelte.js';
import type { OcclusionRect } from '$lib/utils/occlusion.js';
import { boxesAlongLine, clipLine, linePath, placeAlongLine } from '$lib/utils/lineLabel.js';
import { getTextRect, getTextStyle } from '$lib/utils/string.js';
import { vectorTileLabelPriority, type VectorTileFeature } from '$lib/utils/vectorTile.js';
import { getGeoTileContext } from '../GeoTile/GeoTileContext.js';

export type { VectorTileFeature };

export type GeoTileLabelsPropsWithoutHTML = {
  /**
   * The tiles' source layer(s) whose points and lines to label (ex. OpenMapTiles' `'place'` and
   * `'transportation_name'`, Shortbread's `'place_labels'` and `'street_labels'`), else all of
   * them.  A point's label is centered on it, a line's lies along it.
   */
  layer?: string | string[];
  /** Which of their points and lines to label (ex. `(f) => f.properties.class === 'city'`) */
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
   * first.  By default, points before lines: points by a lower `rank` (OpenMapTiles), else a
   * larger `population` (Shortbread), and lines by their road class (major roads first), else as
   * the tiles list them.
   */
  priority?: string | ((feature: VectorTileFeature) => number);
  /**
   * Leave out labels overlapping one placed before: its own (by `priority`), or those of a
   * `GeoTileLabels` declared after it in the same `GeoTile` (placed first, as a map style's label
   * layers on top are).  Pass an object to keep more room around them (ex. `{ padding: 8 }`).
   * Off, its labels are all drawn, and keep none of the others out.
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

type GeoTileLabelBounds = OcclusionRect | OcclusionRect[];

/** A label placed on screen */
export type GeoTileLabel = {
  /** The same for the same point however the map moves (or which tile it's from), to key it by */
  key: string;
  value: string;
  /** Where its point (or a line's label's middle) is, in the chart's plot area pixels */
  x: number;
  y: number;
  /** For a line, SVG path data along it for the label to lie along (left to right) */
  path?: string;
  fill?: string;
  stroke?: string;
  feature: VectorTileFeature;
};

/** Pixels between labels of the same line's name, at least */
const lineSpacing = 250;

/**
 * A `GeoTileLabels`' labels: the points of the tiles drawn (each in its own tile's square, as
 * neighbors repeat those near their edges), placed on screen, those overlapping a higher priority
 * one left out
 */
export class GeoTileLabelsState {
  #props: () => GeoTileLabelsProps;
  #ctx = getChartContext();
  #geoTile = getGeoTileContext();

  /** Where labels are kept from overlapping: its `GeoTile`'s, with its other `GeoTileLabels`' */
  #collisions: LabelCollisions;

  constructor(props: () => GeoTileLabelsProps) {
    this.#props = props;
    if (!this.#geoTile) {
      console.warn('GeoTileLabels: draw it in a `GeoTile` with a vector `format` (ex. `"mvt"`)');
    }
    this.#collisions = this.#geoTile?.collisions ?? new LabelCollisions();
    // Placed among them now (in the order declared), until it's gone
    const remove = this.#collisions.add(
      () => (this.#occludes ? this.#candidates.map(({ candidate }) => candidate) : []),
      () => {
        const occlude = this.#props().occlude;
        return (typeof occlude === 'object' ? occlude.padding : undefined) ?? 2;
      }
    );
    $effect(() => remove);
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

  /** Its labels that fit, each with where it would be on screen */
  #candidates = $derived.by((): { label: GeoTileLabel; candidate: LabelCandidate }[] => {
    const { layer, filter, value = 'name', priority } = this.#props();
    const { fill, stroke } = this.#props();
    const cScale = this.#ctx.cScale;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const width = this.#ctx.width;
    const height = this.#ctx.height;
    const bounds = { width, height };

    /** Each label's text measured once, about its middle */
    const style = this.#style;
    const sizes = new Map<string, ReturnType<typeof getTextRect>>();
    const sizeOf = (text: string) => {
      let size = sizes.get(text);
      if (!size) {
        size = getTextRect(text, 0, 0, { style, textAnchor: 'middle', verticalAnchor: 'middle' });
        sizes.set(text, size);
      }
      return size;
    };

    const labels = new Map<string, GeoTileLabel>();
    const boxes = new Map<GeoTileLabel, OcclusionRect | OcclusionRect[]>();
    for (const draw of this.#geoTile?.draws ?? []) {
      const [u, v, size] = draw.view;
      const [tx, ty, tz] = draw.tile;
      const { box } = draw;
      // From a share of the tile to the plot area, and to a share of the world (the same from any
      // tile's data, to key a label by)
      const toX = (px: number) => box.x + ((px - u) / size) * box.width;
      const toY = (py: number) => box.y + ((py - v) / size) * box.height;
      const world = (px: number, py: number) =>
        `${((tx + px) / 2 ** tz).toFixed(6)},${((ty + py) / 2 ** tz).toFixed(6)}`;
      for (const name of names ?? Object.keys(draw.data)) {
        const tileLayer = draw.data[name];
        if (!tileLayer) continue;
        const extent = tileLayer.extent;
        for (const feature of tileLayer.features) {
          if (feature.type === 'Polygon') continue;
          if (filter && !filter(feature)) continue;
          const raw = textOf(feature);
          if (raw == null || raw === '') continue;
          const text = String(raw);
          const add = (
            key: string,
            x: number,
            y: number,
            bounds: GeoTileLabelBounds,
            path?: string
          ) => {
            const label: GeoTileLabel = {
              key,
              value: text,
              x,
              y,
              path,
              fill: resolveColorProp(fill, feature, cScale),
              stroke: resolveColorProp(stroke, feature, cScale),
              feature,
            };
            labels.set(key, label);
            boxes.set(label, bounds);
          };
          for (const part of feature.geometry) {
            if (feature.type === 'Point') {
              for (let i = 0; i < part.length; i += 2) {
                // As a share of the tile: only those in its own square (the part of it drawn)
                const px = part[i] / extent;
                const py = part[i + 1] / extent;
                if (px < u || px >= u + size || py < v || py >= v + size) continue;
                const key = `${name}|${text}|${world(px, py)}`;
                if (labels.has(key)) continue;
                const x = toX(px);
                const y = toY(py);
                // Wholly in the plot area (not cut off at its edge)
                const rect = sizeOf(text);
                const placed = { ...rect, x: x + rect.x, y: y + rect.y };
                if (
                  placed.x < 0 ||
                  placed.y < 0 ||
                  placed.x + placed.width > width ||
                  placed.y + placed.height > height
                )
                  continue;
                add(key, x, y, placed);
              }
            } else {
              // Along a line: each part of it in the tile's own square, where the label fits
              const shares = Array.from(part, (n) => n / extent);
              for (const piece of clipLine(shares, u, v, u + size, v + size)) {
                const key = `${name}|${text}|${world(piece[0], piece[1])}`;
                if (labels.has(key)) continue;
                const points = piece.map((n, i) => (i % 2 ? toY(n) : toX(n)));
                const rect = sizeOf(text);
                const placed = placeAlongLine(points, rect.width, rect.height, bounds);
                if (!placed) continue;
                add(
                  key,
                  placed.x,
                  placed.y,
                  boxesAlongLine(placed.points, rect.height),
                  linePath(placed.points)
                );
              }
            }
          }
        }
      }
    }

    const rank =
      priority == null
        ? vectorTileLabelPriority
        : typeof priority === 'function'
          ? priority
          : (f: VectorTileFeature) => Number(f.properties[priority]) || 0;
    return [...labels.values()].map((label) => ({
      label,
      candidate: {
        boxes: boxes.get(label)!,
        priority: rank(label.feature),
        // A line's name once in a while along it (as each tile it crosses would have it)
        repeat: label.path
          ? { key: label.value, x: label.x, y: label.y, spacing: lineSpacing }
          : undefined,
      },
    }));
  });

  /**
   * Those placed: where they'd overlap a label placed before them (of its own, or another
   * `GeoTileLabels`' of its `GeoTile`) left out, unless `occlude` is off.  In the order found, so
   * the labels drawn keep their order as the map moves.
   */
  readonly labels = $derived.by((): GeoTileLabel[] => {
    const candidates = this.#candidates;
    if (!this.#occludes) return candidates.map(({ label }) => label);
    const placed = this.#collisions.placed;
    return candidates.filter(({ candidate }) => placed.has(candidate)).map(({ label }) => label);
  });

  #occludes = $derived.by(() => this.#props().occlude !== false);

  get chartCtx() {
    return this.#ctx;
  }
}
