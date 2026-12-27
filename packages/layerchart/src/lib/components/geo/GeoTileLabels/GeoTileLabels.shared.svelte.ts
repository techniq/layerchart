import { clsx } from 'clsx';

import type { ColorProp } from '$lib/utils/dataProp.js';
import { fontsLoaded } from '$lib/utils/fonts.svelte.js';
import {
  offscreenMargin,
  type LabelCandidate,
  type LabelCollisions,
} from '$lib/utils/labelCollisions.svelte.js';
import { LabelIds, type LabelSpot } from '$lib/utils/labelIds.js';
import { boxesAlongLine, placeAtAnchors, pointAtAnchor } from '$lib/utils/lineLabel.js';
import type { OcclusionRect } from '$lib/utils/occlusion.js';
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
  labelFontSize,
  labelLineHeight,
  tileLabelGroup,
  tileLabelKey,
  tileLabelLines,
  tileLabelPieces,
  tileLabelSizes,
  tileLabelText,
  type TileLabelLine,
} from '$lib/utils/tileLabels.js';
import type { Placement } from '$lib/components/types.js';
import {
  vectorTileLabelPriority,
  type VectorTileCoords,
  type VectorTileData,
  type VectorTileFeature,
} from '$lib/utils/vectorTile.js';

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

/** A loaded vector tile to label */
export type GeoTileLabelsTile = {
  tile: VectorTileCoords;
  data: VectorTileData;
  /** The part of it drawn, its corner and size as shares of it: all of it, unless given */
  view?: [u: number, v: number, size: number];
  /**
   * Pixels across it's taken to be, however large it's drawn, so its lines' labels stay put as the
   * map zooms: as at its own zoom, or each whole zoom past it (ex. past the service's deepest), for
   * its lines to have room for as many as they're drawn with
   */
  pixels: number;
};

/** Where the map is on screen */
export type GeoTileLabelsView = {
  /** The pixels labels are placed in */
  width: number;
  height: number;
  /** Pixels across the world is (at the middle of the view) */
  world: number;
  /** Where the `i`th of `points` is on screen, or `null` where it can't be seen */
  project(points: number[], i: number): { x: number; y: number } | null;
  /** How large a point's label reads there (`1` if not given), or `0` for none */
  scale?(points: number[], i: number): number;
  /** Whether something's in front of it (ex. a ridge): asked only where a label may be placed */
  hidden?(points: number[], i: number): boolean;
};

/** What a layer (`Svg`, `Canvas`, `WebGL`) tells a `GeoTileLabels` of the map it draws */
export type GeoTileLabelsLayer = {
  /** The tiles to label */
  tiles(): GeoTileLabelsTile[];
  /** Where its labels are kept from overlapping others: `undefined` until it's made */
  collisions(): LabelCollisions | undefined;
  /** The element its labels inherit their font from */
  container(): HTMLElement | undefined;
  /**
   * Where spots of the world (`x` / `y` pairs, as shares of it across and down) are, as `view`
   * reads them: found once, until what it reads changes (so not as a camera moves).  The same
   * spots, unless given.
   */
  place?(): (spots: number[]) => number[];
  view(): GeoTileLabelsView;
};

/** A label on screen */
export type GeoTileLabel = {
  /** The same for the same place however the map moves (or which tile it's from), to key it by */
  key: string;
  /** Its text, on as many lines as it's wrapped to */
  value: string;
  /** Where it is on screen: its point, or the middle of its text along a line */
  x: number;
  y: number;
  /** An image at its point */
  icon?: PointLabelIcon;
  /** The ways its text and icon may be laid out about its point (see `pointLabelLayouts`) */
  layouts?: PointLabelLayout[];
  /** How large it reads, its `layouts` grown as much */
  scale: number;
  /** For text along a line, the stretch of it on screen it lies along (left to right) */
  along?: number[];
  /** For a point's, where it is (see `GeoTileLabelsLayer.place`) */
  point?: number[];
  feature: VectorTileFeature;
};

/** A label drawn, and what of it is: each from 0 to 1, less while fading in or out */
export type GeoTileDrawnLabel = GeoTileLabel & { parts: ReturnType<typeof drawnParts> };

/** A tile's point or line to label */
type Source = {
  /** What tells it from labels near it that it's not (see `tileLabelGroup`) */
  group: string;
  text: string;
  feature: VectorTileFeature;
  icon: PointLabelIcon | null;
  /** Its point, or its line's points (see `GeoTileLabelsLayer.place`) */
  spots: number[];
  /** A point's, the same from any tile (a line's labels each have their own) */
  key?: string;
  /** A point past the tile's own square (as services repeat their neighbors' near a tile's edge) */
  past?: boolean;
  /** The spots along a line its label is tried at, fixed on it as the map moves */
  anchors?: number[];
};

/** A label that may be placed */
type Item = {
  label: GeoTileLabel;
  /** Its spot in the world */
  spot: LabelSpot;
  candidate: LabelCandidate;
  /** Whether it's drawn if placed (else it's past the edge: see `offscreenMargin`) */
  drawn: boolean;
};

/**
 * Pixels apart (on the map) a label of a text may be from one of the same text before to be that
 * label: as a tile of another zoom has it at a slightly different spot
 */
const sameLabelPixels = 24;

/** How text along a line is laid out: at its spot */
const lineLayouts: PointLabelLayout[] = [{ text: { x: 0, y: 0, anchor: 'middle' }, boxes: [] }];

/** Whether boxes are all past an area `width` × `height` by `margin` */
function pastBounds(
  boxes: OcclusionRect[],
  { width, height }: { width: number; height: number },
  margin: number
) {
  return boxes.every(
    (box) =>
      box.x + box.width <= -margin ||
      box.y + box.height <= -margin ||
      box.x >= width + margin ||
      box.y >= height + margin
  );
}

/**
 * A `GeoTileLabels`' labels, for any layer: its tiles' points and lines, each once however many
 * tiles have it, placed where the layer has them on screen, those overlapping a higher priority one
 * left out
 */
export class GeoTileLabelsState {
  #props: () => GeoTileLabelsProps;
  #layer: GeoTileLabelsLayer;

  constructor(props: () => GeoTileLabelsProps, layer: GeoTileLabelsLayer) {
    this.#props = props;
    this.#layer = layer;
  }

  /**
   * Place its labels among those of `collisions`, until the returned cleanup runs, by the `order`
   * `GeoTileLabels` are declared in.
   */
  addTo(collisions: LabelCollisions, order?: () => number) {
    return collisions.add(
      () => (this.#occludes ? this.#items.map(({ candidate }) => candidate) : []),
      () => {
        const { occlude } = this.#props();
        return (typeof occlude === 'object' ? occlude.padding : undefined) ?? 2;
      },
      order
    );
  }

  /** The class the labels draw with (and are measured in) */
  readonly className = $derived.by(() => clsx('lc-geo-tile-labels-text', this.#props().class));

  /** The font the labels render in, to measure them: read again only as what decides it changes */
  #style = $derived.by(() => {
    fontsLoaded();
    const { fontSize, style } = this.#props();
    return getTextStyle(this.#layer.container(), clsx('lc-text', this.className), fontSize, style);
  });

  /** Pixels from one line of a wrapped label to the next */
  readonly lineHeight = $derived.by(() => labelFontSize(this.#style) * labelLineHeight);

  /**
   * What picks its labels, each its own: changing only as their values do (a map style's names get
   * a new props object each time its zoom changes, most of them the same as before)
   */
  #sourceLayer = $derived.by(() => this.#props().layer);
  #filter = $derived.by(() => this.#props().filter);
  #value = $derived.by(() => this.#props().value ?? 'name');
  #icon = $derived.by(() => this.#props().icon);
  #spacing = $derived.by(() => this.#props().spacing ?? defaultLineSpacing);
  #width = $derived.by(() => this.#props().width);
  /** Whether its text can be seen (else it's as if it had none: ex. a style's fading in, by zoom) */
  #texted = $derived.by(() => (this.#props().opacity ?? 1) > 0);
  #occludes = $derived.by(() => this.#props().occlude !== false);

  /** Each text's box, measured once (until the font changes) */
  #sizes = $derived.by(() => tileLabelSizes(this.#style, this.#width));

  /** Each tile's lines, those of a name joined: found once, until what picks them changes */
  #lines = $derived.by(() => {
    const source = {
      layer: this.#sourceLayer,
      filter: this.#filter,
      value: this.#value,
      icon: this.#icon,
    };
    const cache = new WeakMap<VectorTileData, TileLabelLine[]>();
    return (data: VectorTileData) => {
      let lines = cache.get(data);
      if (!lines) cache.set(data, (lines = tileLabelLines(data, source)));
      return lines;
    };
  });

  /** Each tile's points, found once, until what picks them changes */
  #points = $derived.by(() => {
    const [layer, filter, value, icon] = [this.#sourceLayer, this.#filter, this.#value, this.#icon];
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const cache = new WeakMap<VectorTileData, Map<string, Source[]>>();
    return ({ tile, data, view = [0, 0, 1] }: GeoTileLabelsTile) => {
      // (By the tile too: one data may be several tiles', ex. a `format` giving the same for each)
      let byPart = cache.get(data);
      if (!byPart) cache.set(data, (byPart = new Map()));
      const id = `${tile.join('/')}|${view.join()}`;
      const cached = byPart.get(id);
      if (cached) return cached;

      const [tx, ty, tz] = tile;
      const [u, v, size] = view;
      // Which time around the world it is, on a map running on past its edge
      const around = Math.floor(tx / 2 ** tz);
      const found = new Map<string, Source>();
      for (const name of names ?? Object.keys(data)) {
        const tileLayer = data[name];
        if (!tileLayer) continue;
        const { extent } = tileLayer;
        for (const feature of tileLayer.features) {
          if (feature.type !== 'Point' || (filter && !filter(feature))) continue;
          const text = tileLabelText(feature, value);
          const own = icon?.(feature) ?? null;
          if (!text && !own) continue;
          const group = tileLabelGroup(name, text, own);
          for (const part of feature.geometry) {
            for (let i = 0; i < part.length; i += 2) {
              const [px, py] = [part[i] / extent, part[i + 1] / extent];
              const [wx, wy] = [(tx + px) / 2 ** tz, (ty + py) / 2 ** tz];
              // (Not one past the world's edge: the other side's, as a tile there repeats it)
              if (wx < around || wx >= around + 1 || wy < 0 || wy >= 1) continue;
              const key = tileLabelKey(group, wx, wy);
              const past = px < u || px >= u + size || py < v || py >= v + size;
              if (!found.has(key))
                found.set(key, { group, text, feature, icon: own, spots: [wx, wy], key, past });
            }
          }
        }
      }
      const points = [...found.values()];
      byPart.set(id, points);
      return points;
    };
  });

  /**
   * Each tile's lines, in its own square (as its neighbors repeat those near its edges): found once,
   * until what picks them (or their font) changes.  Their labels are tried only at the spots along
   * them they fit at (see `tileLabelPieces`).
   */
  #pieces = $derived.by(() => {
    const [linesOf, sizeOf, spacing] = [this.#lines, this.#sizes, this.#spacing];
    const cache = new WeakMap<VectorTileData, Map<string, Source[]>>();
    return ({ tile, data, view, pixels }: GeoTileLabelsTile) => {
      let byPart = cache.get(data);
      if (!byPart) cache.set(data, (byPart = new Map()));
      const id = `${tile.join('/')}|${view?.join()}|${pixels}`;
      let pieces = byPart.get(id);
      if (!pieces) {
        const [tx, ty, tz] = tile;
        pieces = tileLabelPieces(linesOf(data), sizeOf, {
          spacing,
          tileSize: pixels,
          square: view,
        }).map(({ name, text, feature, icon, piece, anchors }) => ({
          group: tileLabelGroup(name, text, icon, true),
          text,
          feature,
          icon,
          spots: piece.map((n, i) => ((i % 2 ? ty : tx) + n) / 2 ** tz),
          anchors,
        }));
        byPart.set(id, pieces);
      }
      return pieces;
    };
  });

  /** The tiles' points and lines, once however many tiles have them */
  #sources = $derived.by((): Source[] => {
    const [pointsOf, piecesOf] = [this.#points, this.#pieces];
    const tiles = this.#layer.tiles();
    // The squares drawn, by zoom (each keyed by a number, quick to find), to tell whether one has a
    // spot of the world
    const byZoom = new Map<number, Set<number>>();
    // (Columns up to a world past either edge, on a map running on around it)
    const squareKey = (x: number, y: number, k: number) => y * 4 * k + x;
    for (const { tile, view = [0, 0, 1] } of tiles) {
      const [x, y] = [(tile[0] + view[0]) / view[2], (tile[1] + view[1]) / view[2]];
      const k = Math.round(2 ** tile[2] / view[2]);
      let squares = byZoom.get(k);
      if (!squares) byZoom.set(k, (squares = new Set()));
      squares.add(squareKey(Math.round(x), Math.round(y), k));
    }
    const drawnAt = ([x, y]: number[]) => {
      for (const [k, squares] of byZoom) {
        if (squares.has(squareKey(Math.floor(x * k), Math.floor(y * k), k))) return true;
      }
      return false;
    };
    const found: Source[] = [];
    const keys = new Set<string>();
    for (const tile of tiles) {
      for (const point of pointsOf(tile)) {
        // Those past its square where no tile drawn has them, so a place just past the map's edge
        // is labeled as its name reaches onto it
        if (keys.has(point.key!) || (point.past && drawnAt(point.spots))) continue;
        keys.add(point.key!);
        found.push(point);
      }
      found.push(...piecesOf(tile));
    }
    return found;
  });

  /** Where they are, as the layer has them */
  #placed = $derived.by(() => {
    const place = this.#layer.place?.();
    return this.#sources.map((source) => ({
      source,
      points: place ? place(source.spots) : source.spots,
    }));
  });

  /** Its labels' ids, kept as the tiles they come from change (see `LabelIds`) */
  #ids = new LabelIds();
  /** Its labels of the pass before, by id, and those since gone, fading out */
  #present = new Map<string, Item>();
  #leaving = new Map<string, { item: Item; since: number }>();

  /** Its labels that fit, on screen or near it, and where */
  #items = $derived.by((): Item[] => {
    const { priority, placement, dx, dy, textAnchor, occlude } = this.#props();
    const parts = typeof occlude === 'object' ? occlude : undefined;
    const rank =
      priority == null
        ? vectorTileLabelPriority
        : typeof priority === 'function'
          ? priority
          : (f: VectorTileFeature) => Number(f.properties[priority]) || 0;
    const [sizeOf, texted] = [this.#sizes, this.#texted];
    const view = this.#layer.view();
    const near = sameLabelPixels / view.world;
    // (Placed a while past the edge too, though not drawn: see `offscreenMargin`)
    const margin = { margin: offscreenMargin };

    const found: Item[] = [];
    for (const { source, points } of this.#placed) {
      const { group, feature, spots, anchors } = source;
      // (Not one as yet see-through, ex. a style's fading in as the map zooms)
      const icon = source.icon?.opacity === 0 ? null : source.icon;
      const { value, width, height } = sizeOf(texted ? source.text : '', !!anchors);
      if (!value && !icon) continue;
      const add = (
        spot: [x: number, y: number],
        label: Omit<GeoTileLabel, 'key' | 'value' | 'feature' | 'scale'> & { scale?: number },
        candidate: Pick<LabelCandidate, 'boxes' | 'others' | 'hidden'>,
        drawn: boolean
      ) => {
        const key = source.key ?? tileLabelKey(group, ...spot);
        found.push({
          label: { scale: 1, ...label, key, value, feature },
          spot: { group, x: spot[0], y: spot[1], id: key, near },
          candidate: { ...candidate, priority: rank(feature), id: key },
          drawn,
        });
      };

      if (!anchors) {
        const at = view.project(points, 0);
        const scale = at ? (view.scale?.(points, 0) ?? 1) : 0;
        if (!at || !scale) continue;
        const options = { placement, dx, dy, textAnchor, icon, occlude: parts };
        const layouts = pointLabelLayouts(width, height, options);
        const placing = layoutBoxes(layouts, at.x, at.y, scale);
        const boxes = [placing, ...(placing.others ?? [])].flatMap(({ boxes }) => boxes);
        if (pastBounds(boxes, view, offscreenMargin)) continue;
        add(
          [spots[0], spots[1]],
          { ...at, scale, point: points, layouts, icon: icon ?? undefined },
          { ...placing, hidden: view.hidden && (() => view.hidden!(points, 0)) },
          // Drawn while any of it is on screen: cut off at its edge as the map moves, as the tiles
          // are, rather than gone as soon as it reaches it
          !pastBounds(boxes, view, 0)
        );
        continue;
      }

      if (source.icon && !icon) continue;
      // Along a line: each run of it on screen (from its point `start`), at the spots of the line
      // in it where the label fits
      let run = { start: 0, line: [] as number[] };
      const runs = [run];
      for (let i = 0; i < spots.length / 2; i++) {
        const at = view.project(points, i);
        if (at && !view.hidden?.(points, i)) run.line.push(at.x, at.y);
        else runs.push((run = { start: i + 1, line: [] }));
      }
      for (const { start, line } of runs) {
        const end = start + line.length / 2 - 1;
        const inRun = anchors.filter((a) => a >= start && a <= end).map((a) => a - start);
        const box = icon ?? { width, height };
        for (const at of placeAtAnchors(line, inRun, box.width, box.height, view, margin)) {
          const spot = pointAtAnchor(spots, at.anchor + start);
          const { x, y, drawn } = at;
          if (icon) {
            // Its text over its icon (ex. a road's number on its shield), rather than along it
            const layouts = pointLabelLayouts(width, height, { icon, occlude: parts });
            add(spot, { x, y, layouts, icon }, layoutBoxes(layouts, x, y), drawn);
          } else {
            const boxes = boxesAlongLine(at.points, height);
            add(spot, { x, y, along: at.points }, { boxes }, drawn);
          }
        }
      }
    }

    // Each the label of its text there before (from whichever tile), and one copy of each
    const ids = this.#ids.match(found.map(({ spot }) => spot));
    const present = new Map<string, Item>();
    found.forEach((item, i) => {
      const id = ids[i];
      if (id == null) return;
      item.label.key = item.spot.id = id;
      // (Ties placed the same however the map moves, not by which tiles come first)
      item.candidate.id = id;
      present.set(id, item);
    });
    const leaving = this.#leave(present, view);
    this.#present = present;
    return [...present.values(), ...leaving];
  });

  /**
   * Those of the pass before gone since (ex. not in a tile of the zoom now), kept at their spot
   * while they fade out, rather than gone at once
   */
  #leave(present: Map<string, Item>, view: GeoTileLabelsView) {
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const fade = this.#occludes ? (this.#layer.collisions()?.fadeDuration ?? 0) : 0;
    for (const [id, item] of this.#present) {
      if (!present.has(id) && !this.#leaving.has(id)) this.#leaving.set(id, { item, since: now });
    }
    const place = this.#layer.place?.();
    const items: Item[] = [];
    for (const [id, { item, since }] of this.#leaving) {
      const { label, spot, candidate } = item;
      const spots = [spot.x, spot.y];
      const point = place ? place(spots) : spots;
      const at = present.has(id) || now - since >= 2 * fade ? null : view.project(point, 0);
      if (!at) {
        this.#leaving.delete(id);
        continue;
      }
      const [mx, my] = [at.x - label.x, at.y - label.y];
      const boxes = moveBoxes([candidate.boxes].flat(), mx, my);
      items.push({
        label: {
          ...label,
          ...at,
          point: label.point && point,
          along: label.along?.map((n, i) => n + (i % 2 ? my : mx)),
        },
        spot,
        candidate: { boxes, priority: -Infinity, id, leaving: true },
        drawn: !pastBounds(boxes, view, 0),
      });
    }
    // (So one coming back is the same label again)
    this.#ids.keep(items.map(({ spot }) => spot));
    return items;
  }

  /**
   * Those placed (and those fading out): where they'd overlap a label placed before them (of its
   * own, or another `GeoTileLabels`' of its `GeoTile`) left out, unless `occlude` is off.  In the
   * order found, so the labels drawn keep their order as the map moves.
   */
  readonly labels = $derived.by((): GeoTileDrawnLabel[] => {
    const collisions = this.#occludes ? this.#layer.collisions() : null;
    // (None until where they're placed is made, rather than all of them at once)
    if (collisions === undefined) return [];
    const placed = collisions?.placed;
    const labels: GeoTileDrawnLabel[] = [];
    for (const { label, candidate, drawn } of this.#items) {
      if (!drawn || (placed ? !placed.has(candidate) : candidate.hidden?.())) continue;
      const shown = collisions?.shown(candidate) ?? [[0, 1]];
      labels.push({ ...label, parts: drawnParts(label.layouts ?? lineLayouts, shown) });
    }
    return labels;
  });
}
