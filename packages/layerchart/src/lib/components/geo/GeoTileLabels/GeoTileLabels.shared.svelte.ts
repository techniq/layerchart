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
import { LabelIds, type LabelSpot } from '$lib/utils/labelIds.js';
import {
  drawnParts,
  layoutBoxes,
  moveBoxes,
  pointLabelLayouts,
  type LabelPartOcclusion,
  type PointLabelIcon,
  type PointLabelLayout,
} from '$lib/utils/pointLabel.js';
import { getTextStyle } from '$lib/utils/string.js';
import {
  defaultLineSpacing,
  comesInto,
  labelFontSize,
  labelLineHeight,
  labelSpacing,
  tileLabelLines,
  tileLabelSizes,
  tileLabelText,
  type TileLabelLine,
} from '$lib/utils/tileLabels.js';
import type { Placement } from '$lib/components/types.js';
import { vectorTileLabelPriority, type VectorTileFeature } from '$lib/utils/vectorTile.js';
import { getGeoTileContext, type GeoTileDraw } from '../GeoTile/GeoTileContext.js';

export type { LabelPartOcclusion, PointLabelIcon, VectorTileFeature };

export type GeoTileLabelsPropsWithoutHTML = {
  /**
   * The tiles' source layer(s) whose points and lines to label (ex. OpenMapTiles' `'place'` and
   * `'transportation_name'`, Shortbread's `'place_labels'` and `'street_labels'`), else all of
   * them.  A point's label is centered on it (or as `placement` says), a line's lies along it.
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
   * layers on top are).  Off, its labels are all drawn, and keep none of the others out.  Pass an
   * object to say how:
   * - `padding`: pixels of room kept around them (`2` by default)
   * - `text` / `icon`: for a label's text or its icon, its own `padding`, whether it's `optional`
   *   (left out where it overlaps, the other kept if that fits), or may `overlap` those placed before
   *
   * @default true
   */
  occlude?: boolean | { padding?: number; text?: LabelPartOcclusion; icon?: LabelPartOcclusion };
  /** Text color: a CSS color, or a data key / function of the feature run through the color scale */
  fill?: ColorProp<VectorTileFeature>;
  /** Halo color (behind the text), as `fill` takes one */
  stroke?: ColorProp<VectorTileFeature>;
  /** Halo width in pixels */
  strokeWidth?: number;
  /** Text size in pixels (or a CSS size) */
  fontSize?: number | string;
  /**
   * Pixels across a point's text wraps at, onto lines of about the same width
   *
   * @default 10 times the text size
   */
  width?: number;
  /**
   * Pixels between a line's labels, at least (as its tile is at its own zoom, so they stay put as
   * the map moves)
   *
   * @default 250
   */
  spacing?: number;
  /**
   * Where each point's text is about it: on the side of it named (ex. `'bottom'`, below it, its
   * top at the point), else centered on it.  Of a list, on the first side it fits (ex.
   * `['right', 'left', 'top']`).
   *
   * @default 'center'
   */
  placement?: Placement | Placement[];
  /**
   * Pixels to move points' text across and down from where `placement` puts it (for a list, out
   * from the point, whichever side it's on).  By default, just enough to be clear of its `icon`.
   */
  dx?: number;
  dy?: number;
  /**
   * Which side a point's wrapped lines are aligned on: their left (`'start'`), right (`'end'`), or
   * centered (`'middle'`)
   *
   * @default the side nearest the point, by `placement`
   */
  textAnchor?: 'start' | 'middle' | 'end';
  /**
   * An image drawn at each point (ex. a map style's icon for a kind of place), or along a line at
   * the spots its label is placed, its text over it (ex. a road's number on its shield): a
   * function of the feature giving the image's `href` and size in pixels, or nothing for none.  A
   * point with an icon is labeled without text too.
   */
  icon?: (feature: VectorTileFeature) => PointLabelIcon | null | undefined;
  opacity?: number;
  /** CSS classes to style the text by (ex. `font-semibold fill-blue-800`), where its props don't say */
  class?: string;
  /** Inline CSS for the text (ex. `font-style: italic; letter-spacing: 0.1em`) */
  style?: string;
};

export type GeoTileLabelsProps = GeoTileLabelsPropsWithoutHTML;

/** A label placed on screen */
export type GeoTileLabel = {
  /** The same for the same point however the map moves (or which tile it's from), to key it by */
  key: string;
  /** Its text, on as many lines as it's wrapped to */
  value: string;
  /** Where it is, in the chart's plot area pixels: its point, or the middle of its text along a line */
  x: number;
  y: number;
  /** An image at its point */
  icon?: PointLabelIcon;
  /** The ways its text and icon may be laid out about its point (see `pointLabelLayouts`) */
  layouts?: PointLabelLayout[];
  /** For a line, SVG path data along it for the label to lie along (left to right) */
  path?: string;
  fill?: string;
  stroke?: string;
  feature: VectorTileFeature;
};

/** A tile's line to label: a part of it in the tile's square drawn, as shares of the tile */
type TileLine = TileLabelLine & {
  piece: number[];
  /** The spots along it its label is tried at (see `spaceAnchors`) */
  anchors: number[];
};

/** A label's size for spacing it along a line: its text's, or its icon's where larger */
function labelSize(text: { width: number; height: number }, icon: PointLabelIcon | null) {
  return icon
    ? { width: Math.max(text.width, icon.width), height: Math.max(text.height, icon.height) }
    : text;
}

/**
 * Pixels apart (on the map) a label of a text may be from one of the same text before to be that
 * label: as a tile of another zoom has it at a slightly different spot
 */
const sameLabelPixels = 24;

/** Whether boxes are all past an area `width` × `height` by `margin` */
function pastBounds(boxes: OcclusionRect[], width: number, height: number, margin: number) {
  return boxes.every(
    (box) =>
      box.x + box.width <= -margin ||
      box.y + box.height <= -margin ||
      box.x >= width + margin ||
      box.y >= height + margin
  );
}

/** A label that may be placed, and whether it's drawn if it is (else it's past the plot area) */
type Candidate = { label: GeoTileLabel; candidate: LabelCandidate; drawn: boolean };

/**
 * A label as last found, to keep at its spot while it fades out once gone: its spot in the world
 * (and where that was in the plot area, to move it by as the map does), and since when it's gone
 */
type Leaving = {
  label: GeoTileLabel;
  boxes: OcclusionRect[];
  points?: number[];
  spot: LabelSpot;
  at: [number, number];
  since: number;
};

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
      this.#props().fontSize,
      this.#props().style
    );
  });

  /** Pixels from one line of a wrapped label to the next */
  readonly lineHeight = $derived.by(() => labelFontSize(this.#style) * labelLineHeight);

  /**
   * What picks its labels, each its own: changing only as their values do (a map style's names get
   * a new props object each time its zoom changes, most of them the same as before)
   */
  #layer = $derived.by(() => this.#props().layer);
  #filter = $derived.by(() => this.#props().filter);
  #value = $derived.by(() => this.#props().value ?? 'name');
  #icon = $derived.by(() => this.#props().icon);
  #spacing = $derived.by(() => this.#props().spacing ?? defaultLineSpacing);
  /** Whether its text can be seen (else it's as if it had none: ex. a style's fading in, by zoom) */
  #texted = $derived.by(() => (this.#props().opacity ?? 1) > 0);

  /** Each text's box, measured once (until the font changes) */
  #sizes = $derived.by(() => tileLabelSizes(this.#style, this.#props().width));

  /** Each tile's lines, those of a name joined: found once, until what picks them changes */
  #joined = $derived.by(() => {
    const source = {
      layer: this.#layer,
      filter: this.#filter,
      value: this.#value,
      icon: this.#icon,
    };
    const cache = new WeakMap<object, TileLabelLine[]>();
    return (data: GeoTileDraw['data']) => {
      let lines = cache.get(data);
      if (!lines) cache.set(data, (lines = tileLabelLines(data, source)));
      return lines;
    };
  });

  /**
   * Each tile's lines to label, by its data and the part of it drawn (and its size): found once,
   * as the map moves, until what picks them (or their font) changes
   */
  #tileLines = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [this.#joined, this.#sizes, this.#spacing];
    return new WeakMap<object, Map<string, TileLine[]>>();
  });

  /**
   * A tile's lines to label: each part of them in the square of it drawn, with the spots along it
   * their labels fit at, those of a name no nearer than half `spacing` to another in the tile
   */
  #linesOf(draw: GeoTileDraw, tileSize: number): TileLine[] {
    const cache = this.#tileLines;
    let byView = cache.get(draw.data);
    if (!byView) cache.set(draw.data, (byView = new Map()));
    const id = `${draw.key}|${tileSize}`;
    const cached = byView.get(id);
    if (cached) return cached;

    const sizeOf = this.#sizes;
    const [u, v, size] = draw.view;
    // `spacing` apart on the tile at its own zoom (`tileSize` across), as a share of it: so fixed
    // as the map zooms
    const spacing = this.#spacing / tileSize;
    const lines: TileLine[] = [];
    const sized: { width: number; height: number }[] = [];
    for (const line of this.#joined(draw.data)) {
      const rect = labelSize(sizeOf(line.text, true), line.icon);
      const own = { width: rect.width / tileSize, height: rect.height / tileSize };
      const square = [u, v, u + size, v + size] as const;
      for (const piece of clipLine(line.points, ...square)) {
        // (Half of it in from the tile's edge, where the line comes in from the tile beside it)
        const anchors = anchorsAlongLine(
          piece,
          labelSpacing(spacing, own.width),
          comesInto(piece, ...square)
        );
        lines.push({ ...line, piece, anchors });
        sized.push(own);
      }
    }
    const spaced = spaceAnchors(
      lines.map(({ text, icon, piece, anchors }, i) => ({
        text: icon ? `${icon.href}|${text}` : text,
        points: piece,
        anchors,
        ...sized[i],
      })),
      // (Other lines of the name, ex. a road's other side, may be half as near)
      spacing / 2
    );
    const kept = lines
      .map((line, i) => ({ ...line, anchors: spaced[i] }))
      .filter((line) => line.anchors.length);
    byView.set(id, kept);
    return kept;
  }

  /** Its labels that fit, each with where it would be on screen */
  #candidates = $derived.by((): Candidate[] => {
    const { priority, fill, stroke, placement, dx, dy, textAnchor, occlude } = this.#props();
    const parts = typeof occlude === 'object' ? occlude : undefined;
    const texted = this.#texted;
    const iconOf = this.#icon;
    const layer = this.#layer;
    const filter = this.#filter;
    const value = this.#value;
    const cScale = this.#ctx.cScale;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const width = this.#ctx.width;
    const height = this.#ctx.height;
    const bounds = { width, height };
    // (Lines' labels placed a while past it too, as points' are)
    const near = { margin: offscreenMargin };
    const sizeOf = this.#sizes;

    const labels = new Map<string, GeoTileLabel>();
    const boxes = new Map<GeoTileLabel, Pick<LabelCandidate, 'boxes' | 'others'>>();
    // Where each is in the world, to keep it the same label from one tile's copy to another's
    const spots = new Map<GeoTileLabel, LabelSpot>();
    // A line's label's stretch of it, in the plot area
    const pointsOf = new Map<GeoTileLabel, number[]>();
    /** Where it is, as shares of the world, and how near another of its text must be to be it */
    let spot: Omit<LabelSpot, 'id'>;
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
      bounds: Pick<LabelCandidate, 'boxes' | 'others'>,
      drawn: boolean,
      { path, icon, layouts }: Pick<GeoTileLabel, 'path' | 'icon' | 'layouts'>
    ) => {
      const label: GeoTileLabel = {
        key,
        value: text,
        x,
        y,
        icon,
        layouts,
        path,
        fill: resolveColorProp(fill, feature, cScale),
        stroke: resolveColorProp(stroke, feature, cScale),
        feature,
      };
      labels.set(key, label);
      boxes.set(label, bounds);
      spots.set(label, { ...spot, id: key });
      if (!drawn) offscreen.add(label);
    };
    for (const draw of draws) {
      const [u, v, size] = draw.view;
      const [tx, ty, tz] = draw.tile;
      const { box } = draw;
      // The tile's size at its own zoom (the `GeoTile`'s `tileSize` across), or each whole zoom past
      // it (ex. past the service's deepest), so its lines have room for as many as they're drawn with
      const zoom = this.#geoTile?.zoom ?? tz;
      const own = 2 ** Math.round(Math.log2(box.width / size / 2 ** (zoom - tz)));
      const tileSize = own * 2 ** Math.max(0, Math.floor(zoom) - tz);
      // From a share of the tile to the plot area, and to a share of the world (the same from any
      // tile's data, to key a label by)
      const toX = (px: number) => box.x + ((px - u) / size) * box.width;
      const toY = (py: number) => box.y + ((py - v) / size) * box.height;
      const world = (px: number, py: number) =>
        `${((tx + px) / 2 ** tz).toFixed(6)},${((ty + py) / 2 ** tz).toFixed(6)}`;
      // A few pixels, as a share of the world
      const sameNear = sameLabelPixels / ((box.width / size) * 2 ** tz);
      /** A spot in the plot area as a share of the world */
      const spotAt = (group: string, x: number, y: number) => ({
        group,
        x: (tx + u + ((x - box.x) / box.width) * size) / 2 ** tz,
        y: (ty + v + ((y - box.y) / box.height) * size) / 2 ** tz,
        near: sameNear,
      });
      for (const name of names ?? Object.keys(draw.data)) {
        const tileLayer = draw.data[name];
        if (!tileLayer) continue;
        const extent = tileLayer.extent;
        for (const feature of tileLayer.features) {
          if (feature.type !== 'Point') continue;
          if (filter && !filter(feature)) continue;
          const text = tileLabelText(feature, value);
          const found = iconOf?.(feature) ?? null;
          // (Not one as yet see-through, ex. a style's fading in as the map zooms)
          const icon = found?.opacity === 0 ? null : found;
          const lines = sizeOf(texted ? text : '');
          if (!lines.value && !icon) continue;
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
              spot = { group: `${name}|${text}`, x: wx, y: wy, near: sameNear };
              const x = toX(px);
              const y = toY(py);
              // Drawn while any of it is in the plot area: cut off at its edge as the map moves,
              // as the tiles are, rather than gone as soon as it reaches it.  Placed (to keep
              // others from it) a while past it too.
              const layouts = pointLabelLayouts(lines.width, lines.height, {
                placement,
                dx,
                dy,
                textAnchor,
                icon,
                occlude: parts,
              });
              const placed = layoutBoxes(layouts, x, y);
              const all = [placed, ...(placed.others ?? [])].flatMap(({ boxes }) => boxes);
              if (pastBounds(all, width, height, offscreenMargin)) continue;
              add(key, lines.value, feature, x, y, placed, !pastBounds(all, width, height, 0), {
                icon: icon ?? undefined,
                layouts,
              });
            }
          }
        }
      }
      // Along a line: each part of it in the tile's square drawn, at the spots its label fits
      for (const { name, text, feature, icon, piece, anchors } of this.#linesOf(draw, tileSize)) {
        const points = piece.map((n, i) => (i % 2 ? toY(n) : toX(n)));
        const rect = sizeOf(texted ? text : '', true);
        if (icon) {
          if (icon.opacity === 0) continue;
          // At spots along it, its text over its icon (ex. a road's number on its shield)
          const layouts = pointLabelLayouts(rect.width, rect.height, { icon, occlude: parts });
          for (const at of placeAtAnchors(points, anchors, icon.width, icon.height, bounds, near)) {
            const key = `${name}|${text}|${world(piece[0], piece[1])}|${at.anchor.toFixed(4)}`;
            if (labels.has(key)) continue;
            spot = spotAt(`${name}|${text}|line`, at.x, at.y);
            add(key, rect.value, feature, at.x, at.y, layoutBoxes(layouts, at.x, at.y), at.drawn, {
              icon,
              layouts,
            });
          }
          continue;
        }
        if (!rect.value) continue;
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
          spot = spotAt(`${name}|${text}|line`, placed.x, placed.y);
          add(
            key,
            text,
            feature,
            placed.x,
            placed.y,
            { boxes: boxesAlongLine(placed.points, rect.height) },
            placed.drawn,
            { path: linePath(placed.points) }
          );
          pointsOf.set(labels.get(key)!, placed.points);
        }
      }
    }

    const rank =
      priority == null
        ? vectorTileLabelPriority
        : typeof priority === 'function'
          ? priority
          : (f: VectorTileFeature) => Number(f.properties[priority]) || 0;
    /** A spot of the world (as shares of it) in the plot area, where a tile drawn has it */
    const plotOf = (wx: number, wy: number): [number, number] | null => {
      for (const { tile, view, box } of draws) {
        const k = 2 ** tile[2];
        const lx = wx * k - tile[0] - view[0];
        const ly = wy * k - tile[1] - view[1];
        if (lx >= 0 && lx < view[2] && ly >= 0 && ly < view[2])
          return [box.x + (lx / view[2]) * box.width, box.y + (ly / view[2]) * box.height];
      }
      return null;
    };
    const now = typeof performance === 'undefined' ? 0 : performance.now();

    // Each the label of its text there before (from whichever tile), and one copy of each
    const found = [...labels.values()];
    const ids = this.#ids.match(found.map((label) => spots.get(label)!));
    const result: Candidate[] = [];
    const present = new Map<string, Leaving>();
    found.forEach((label, i) => {
      const id = ids[i];
      if (id == null) return;
      label.key = id;
      const placing = boxes.get(label)!;
      const labelBoxes = placing.boxes;
      result.push({
        label,
        candidate: {
          ...placing,
          priority: rank(label.feature),
          // (Ties placed the same however the map moves, not by which tiles are drawn first)
          id,
        },
        drawn: !offscreen.has(label),
      });
      const spot = { ...spots.get(label)!, id };
      const at = plotOf(spot.x, spot.y);
      if (at) {
        const list = Array.isArray(labelBoxes) ? labelBoxes : [labelBoxes];
        present.set(id, { label, boxes: list, points: pointsOf.get(label), spot, at, since: now });
      }
    });

    // Those gone since (ex. not in a tile of the zoom now), kept at their spot while they fade
    // out, rather than gone at once
    const linger = this.#occludes ? this.#collisions.fadeDuration * 2 : 0;
    for (const [id, gone] of this.#present) {
      if (!present.has(id) && !this.#leaving.has(id))
        this.#leaving.set(id, { ...gone, since: now });
    }
    const kept: LabelSpot[] = [];
    for (const [id, gone] of this.#leaving) {
      const at =
        present.has(id) || now - gone.since > linger ? null : plotOf(gone.spot.x, gone.spot.y);
      if (!at) {
        this.#leaving.delete(id);
        continue;
      }
      const [dx, dy] = [at[0] - gone.at[0], at[1] - gone.at[1]];
      const { label: was } = gone;
      const label: GeoTileLabel = {
        ...was,
        x: was.x + dx,
        y: was.y + dy,
        path: gone.points ? linePath(gone.points.map((n, i) => n + (i % 2 ? dy : dx))) : was.path,
      };
      const moved = moveBoxes(gone.boxes, dx, dy);
      result.push({
        label,
        candidate: { boxes: moved, priority: -Infinity, id, leaving: true },
        drawn: !pastBounds(moved, width, height, 0),
      });
      kept.push(gone.spot);
    }
    // (So one coming back is the same label again)
    this.#ids.keep(kept);
    this.#present = present;
    return result;
  });

  /** Its labels of the pass before, by id, and those since gone, fading out (see `Leaving`) */
  #present = new Map<string, Leaving>();
  #leaving = new Map<string, Leaving>();

  /** Its labels' ids, kept as the tiles they come from change (see `LabelIds`) */
  #ids = new LabelIds();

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
    const ways = new Map<GeoTileLabel, readonly [number, number][]>();
    for (const { label, candidate, drawn } of candidates) {
      if (!drawn || (placed && !placed.has(candidate))) continue;
      labels.push(label);
      if (collisions) ways.set(label, collisions.shown(candidate));
    }
    return { labels, ways };
  });

  readonly labels = $derived.by((): GeoTileLabel[] => this.#shown.labels);

  /**
   * What of a label is drawn, and how shown each is, from 0 to 1 (less while fading in or out, as
   * which are placed changes): its icon, and its text where it's placed (as a line's is, at its spot)
   */
  partsOf(label: GeoTileLabel) {
    const shown = this.#shown.ways.get(label) ?? [[0, 1]];
    return drawnParts(
      label.layouts ?? [{ text: { x: 0, y: 0, anchor: 'middle' }, boxes: [] }],
      shown
    );
  }

  #occludes = $derived.by(() => this.#props().occlude !== false);

  get chartCtx() {
    return this.#ctx;
  }
}
