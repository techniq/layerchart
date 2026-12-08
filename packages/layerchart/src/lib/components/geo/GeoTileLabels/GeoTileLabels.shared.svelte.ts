import { clsx } from 'clsx';

import { getChartContext } from '$lib/contexts/chart.js';
import { resolveColorProp, type ColorProp } from '$lib/utils/dataProp.js';
import { fontsLoaded } from '$lib/utils/fonts.svelte.js';
import {
  LabelCollisions,
  offscreenMargin,
  type LabelCandidate,
} from '$lib/utils/labelCollisions.svelte.js';
import type { OcclusionRect } from '$lib/utils/occlusion.js';
import {
  anchorsAlongLine,
  boxesAlongLine,
  clipLine,
  linePath,
  placeAtAnchors,
  spaceAnchors,
} from '$lib/utils/lineLabel.js';
import { getTextRect, getTextStyle } from '$lib/utils/string.js';
import { vectorTileLabelPriority, type VectorTileFeature } from '$lib/utils/vectorTile.js';
import { getGeoTileContext, type GeoTileDraw } from '../GeoTile/GeoTileContext.js';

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

/**
 * Pixels between the spots along a line its label is tried at, and between those of the same name
 * in a tile, at least (on a tile at its own zoom)
 */
const lineSpacing = 250;

/** A tile's line to label: a part of it in the tile's square drawn, as shares of the tile */
type TileLine = {
  name: string;
  text: string;
  feature: VectorTileFeature;
  piece: number[];
  /** The spots along it its label is tried at (see `spaceAnchors`) */
  anchors: number[];
};

/** A label that may be placed, and whether it's drawn if it is (else it's past the plot area) */
type Candidate = { label: GeoTileLabel; candidate: LabelCandidate; drawn: boolean };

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

  /**
   * What picks its labels, each its own: changing only as their values do (a map style's names get
   * a new props object each time its zoom changes, most of them the same as before)
   */
  #layer = $derived.by(() => this.#props().layer);
  #filter = $derived.by(() => this.#props().filter);
  #value = $derived.by(() => this.#props().value ?? 'name');

  /** Each text's box about its middle, measured once (until the font changes) */
  #sizes = $derived.by(() => {
    const style = this.#style;
    const sizes = new Map<string, ReturnType<typeof getTextRect>>();
    return (text: string) => {
      let size = sizes.get(text);
      if (!size) {
        size = getTextRect(text, 0, 0, { style, textAnchor: 'middle', verticalAnchor: 'middle' });
        sizes.set(text, size);
      }
      return size;
    };
  });

  /**
   * Each tile's lines to label, by its data and the part of it drawn (and its size): found once,
   * as the map moves, until what picks them (or their font) changes
   */
  #tileLines = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [this.#layer, this.#filter, this.#value, this.#sizes];
    return new WeakMap<object, Map<string, TileLine[]>>();
  });

  /**
   * A tile's lines to label: each part of them in the square of it drawn, with the spots along it
   * their labels fit at, those of a name no nearer than `lineSpacing` to another in the tile
   */
  #linesOf(draw: GeoTileDraw, tileSize: number): TileLine[] {
    const cache = this.#tileLines;
    let byView = cache.get(draw.data);
    if (!byView) cache.set(draw.data, (byView = new Map()));
    const id = `${draw.key}|${tileSize}`;
    const cached = byView.get(id);
    if (cached) return cached;

    const layer = this.#layer;
    const filter = this.#filter;
    const value = this.#value;
    const sizeOf = this.#sizes;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const [u, v, size] = draw.view;
    // `lineSpacing` apart on the tile at its own zoom (`tileSize` across), as a share of it: so
    // fixed as the map zooms
    const spacing = lineSpacing / tileSize;
    const lines: TileLine[] = [];
    for (const name of names ?? Object.keys(draw.data)) {
      const tileLayer = draw.data[name];
      if (!tileLayer) continue;
      const extent = tileLayer.extent;
      for (const feature of tileLayer.features) {
        if (feature.type !== 'LineString') continue;
        if (filter && !filter(feature)) continue;
        const raw = textOf(feature);
        if (raw == null || raw === '') continue;
        const text = String(raw);
        for (const part of feature.geometry) {
          const shares = Array.from(part, (n) => n / extent);
          for (const piece of clipLine(shares, u, v, u + size, v + size)) {
            lines.push({ name, text, feature, piece, anchors: anchorsAlongLine(piece, spacing) });
          }
        }
      }
    }
    const spaced = spaceAnchors(
      lines.map(({ text, piece, anchors }) => {
        const rect = sizeOf(text);
        return {
          text,
          points: piece,
          anchors,
          width: rect.width / tileSize,
          height: rect.height / tileSize,
        };
      }),
      spacing
    );
    const kept = lines
      .map((line, i) => ({ ...line, anchors: spaced[i] }))
      .filter((line) => line.anchors.length);
    byView.set(id, kept);
    return kept;
  }

  /** Its labels that fit, each with where it would be on screen */
  #candidates = $derived.by((): Candidate[] => {
    const { priority, fill, stroke } = this.#props();
    const layer = this.#layer;
    const filter = this.#filter;
    const value = this.#value;
    const cScale = this.#ctx.cScale;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const width = this.#ctx.width;
    const height = this.#ctx.height;
    const bounds = { width, height };
    // (Lines' labels placed a while past it too, as points' are)
    const near = { margin: offscreenMargin };
    const sizeOf = this.#sizes;

    const labels = new Map<string, GeoTileLabel>();
    const boxes = new Map<GeoTileLabel, OcclusionRect | OcclusionRect[]>();
    // Those placed though past the plot area (see `offscreenMargin`)
    const offscreen = new Set<GeoTileLabel>();
    const draws = this.#geoTile?.draws ?? [];
    // Each tile's square drawn, as shares of the world across and down (its corner and size)
    const squares = draws.map(({ tile: [tx, ty, tz], view: [u, v, size] }) => {
      const k = 2 ** tz;
      return [(tx + u) / k, (ty + v) / k, size / k];
    });
    /** Whether a tile drawn covers a spot of the world (as shares of it) */
    const drawnAt = (wx: number, wy: number) =>
      squares.some(([x, y, size]) => wx >= x && wx < x + size && wy >= y && wy < y + size);
    const add = (
      key: string,
      text: string,
      feature: VectorTileFeature,
      x: number,
      y: number,
      bounds: GeoTileLabelBounds,
      path?: string,
      drawn = true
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
      if (!drawn) offscreen.add(label);
    };
    for (const draw of draws) {
      const [u, v, size] = draw.view;
      const [tx, ty, tz] = draw.tile;
      const { box } = draw;
      // The tile's size at its own zoom (the `GeoTile`'s `tileSize` across)
      const tileSize =
        2 ** Math.round(Math.log2(box.width / size / 2 ** ((this.#geoTile?.zoom ?? tz) - tz)));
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
          if (feature.type !== 'Point') continue;
          if (filter && !filter(feature)) continue;
          const raw = textOf(feature);
          if (raw == null || raw === '') continue;
          const text = String(raw);
          for (const part of feature.geometry) {
            for (let i = 0; i < part.length; i += 2) {
              // As a share of the tile: those in its own square (the part of it drawn), and those
              // past it (as services repeat their neighbors' places near a tile's edge) where no
              // tile drawn has them, so a place just past the map's edge is labeled as its name
              // reaches onto it
              const px = part[i] / extent;
              const py = part[i + 1] / extent;
              const wx = (tx + px) / 2 ** tz;
              const wy = (ty + py) / 2 ** tz;
              // (Not one past the world's edge: the other side's, as a tile there repeats it)
              if (wx < 0 || wx >= 1 || wy < 0 || wy >= 1) continue;
              if ((px < u || px >= u + size || py < v || py >= v + size) && drawnAt(wx, wy))
                continue;
              const key = `${name}|${text}|${world(px, py)}`;
              if (labels.has(key)) continue;
              const x = toX(px);
              const y = toY(py);
              // Drawn while any of it is in the plot area: cut off at its edge as the map moves,
              // as the tiles are, rather than gone as soon as it reaches it.  Placed (to keep
              // others from it) a while past it too.
              const rect = sizeOf(text);
              const placed = { ...rect, x: x + rect.x, y: y + rect.y };
              const past = (margin: number) =>
                placed.x + placed.width <= -margin ||
                placed.y + placed.height <= -margin ||
                placed.x >= width + margin ||
                placed.y >= height + margin;
              if (past(offscreenMargin)) continue;
              add(key, text, feature, x, y, placed, undefined, !past(0));
            }
          }
        }
      }
      // Along a line: each part of it in the tile's square drawn, at the spots its label fits
      for (const { name, text, feature, piece, anchors } of this.#linesOf(draw, tileSize)) {
        const points = piece.map((n, i) => (i % 2 ? toY(n) : toX(n)));
        const rect = sizeOf(text);
        for (const placed of placeAtAnchors(
          points,
          anchors,
          rect.width,
          rect.height,
          bounds,
          near
        )) {
          // (Keyed by where on the line, the same as the map moves)
          const key = `${name}|${text}|${world(piece[0], piece[1])}|${placed.anchor.toFixed(4)}`;
          if (labels.has(key)) continue;
          add(
            key,
            text,
            feature,
            placed.x,
            placed.y,
            boxesAlongLine(placed.points, rect.height),
            linePath(placed.points),
            placed.drawn
          );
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
        // (Ties placed the same however the map moves, not by which tiles are drawn first)
        id: label.key,
      },
      drawn: !offscreen.has(label),
    }));
  });

  /**
   * Those placed (and those fading out): where they'd overlap a label placed before them (of its
   * own, or another `GeoTileLabels`' of its `GeoTile`) left out, unless `occlude` is off.  In the
   * order found, so the labels drawn keep their order as the map moves.
   */
  #shown = $derived.by(() => {
    const candidates = this.#candidates;
    const collisions = this.#occludes ? this.#collisions : null;
    const placed = collisions?.placed;
    const labels: GeoTileLabel[] = [];
    const opacity = new Map<GeoTileLabel, number>();
    for (const { label, candidate, drawn } of candidates) {
      if (!drawn || (placed && !placed.has(candidate))) continue;
      labels.push(label);
      if (collisions) opacity.set(label, collisions.opacity(candidate));
    }
    return { labels, opacity };
  });

  readonly labels = $derived.by((): GeoTileLabel[] => this.#shown.labels);

  /** How shown a label is, from 0 to 1: less while fading in or out (as which are placed changes) */
  opacityOf(label: GeoTileLabel) {
    return this.#shown.opacity.get(label) ?? 1;
  }

  #occludes = $derived.by(() => this.#props().occlude !== false);

  get chartCtx() {
    return this.#ctx;
  }
}
