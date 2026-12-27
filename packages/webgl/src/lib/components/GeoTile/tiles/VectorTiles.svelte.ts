import { flushSync, untrack } from 'svelte';
import {
  EqualStencilFunc,
  Group,
  KeepStencilOp,
  LessDepth,
  SRGBColorSpace,
  Vector4,
  type Object3D,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { geoTileLook, type GeoTileStyle } from 'layerchart/base';
import { resolveColorProp } from 'layerchart/utils/dataProp';
import { wrapTileColumn } from 'layerchart/utils/tile.svelte';
import { loadError } from 'layerchart/utils/tileIdle.svelte';
import type { VectorTileData, VectorTileFeature } from 'layerchart/utils/vectorTile';

import { nextTurn } from '../../../utils/frameBudget.js';
import { setLineAlphas, useLineAlphas } from '../../../utils/paint.svelte.js';
import {
  setLineCaps,
  setLineDistances,
  setLinePlane,
  useLineCaps,
  useLinePlane,
  type LinePlane,
} from '../../../utils/tileLines.js';
import {
  ancestor,
  mercatorWorld,
  tileLatitude,
  tileLongitude,
  type Tile,
} from '../../../utils/tiles.js';
import {
  drawVectorTile,
  getCachedVectorTile,
  loadVectorTileData,
  vectorTileFeatureAt,
  vectorTileLines,
  type TilePart,
  type VectorTileLook,
  type VectorTileStyle,
} from '../../../utils/vectorTileImage.js';
import type { GeoTileLayerProps } from '../../GeoTileLayer/GeoTileLayer.shared.svelte.js';
import type { GeoTileProps } from '../GeoTile.shared.svelte.js';
import type { GeoTileData } from '../GeoTileLayers.js';
import type { Entry, TileImage } from './entry.js';
import type { TileMap } from './TileMap.svelte.js';
import type { TilePicker } from './TilePicker.svelte.js';

type VectorTilesOptions = {
  /** A vector tile's URL */
  readonly url: (x: number, y: number, z: number) => string;
  readonly format: Exclude<GeoTileProps['format'], 'image' | undefined>;
  /** The deepest zoom there are vector tiles of */
  readonly maxZoom: number;
  readonly tileSize: number;
  readonly zoomDelta: number;
  readonly opacity: number;
  /** A CSS color beneath the layers */
  readonly background?: string;
  /** The map style, once loaded, and its icons, once they are */
  readonly styled: GeoTileStyle['current'];
  readonly sprite: GeoTileStyle['sprite'];
  /** Whether it has a style that's yet to load */
  readonly unstyled: boolean;
  /** Its `GeoTileLayer`s' props, in order */
  readonly layers: GeoTileLayerProps[];
  /** Whether one of them stands its areas up (by `z`) */
  readonly standing: boolean;
  /** Whether it's drawn over terrain */
  readonly terrain: boolean;
  /** The tiles drawn */
  readonly tiles: Tile[];
  /** Whether anything wants the tiles' `labelData` */
  readonly wantsData: boolean;
  /** How many images there are to keep, at the least */
  readonly kept: number;
};

/** Vector tiles' look without `GeoTileLayer` children, as the core `GeoTile`'s */
const defaultLayers: GeoTileLayerProps[] = [
  geoTileLook.areas,
  {
    ...geoTileLook.water,
    fill: 'color-mix(in oklab, var(--color-info, rgb(59 130 246)) 35%, transparent)',
  },
  geoTileLook.lines,
];

/** Areas lightly filled and lines in a mid gray, as the core `GeoTileLayer`'s styles draw them */
const areaFill = 'color-mix(in oklab, var(--color-surface-content, currentColor) 8%, transparent)';
const lineStroke =
  'color-mix(in oklab, var(--color-surface-content, currentColor) 35%, transparent)';

const dashOf = (value: string | null | undefined) => value?.split(/[\s,]+/).map(Number) ?? null;

/**
 * A `GeoTile`'s vector tiles: each tile's image, drawn from them as its `style` and `GeoTileLayer`s
 * say, and its lines over it.  Loaded only by charts with vector tiles, along with what reads them.
 */
export class VectorTiles {
  readonly #map: TileMap;
  readonly #picker: TilePicker;
  readonly #options: VectorTilesOptions;

  constructor(map: TileMap, picker: TilePicker, options: VectorTilesOptions) {
    this.#map = map;
    this.#picker = picker;
    this.#options = options;
  }

  // How they look

  /** A CSS color (custom properties and all) as a 2D canvas takes it: `null` for none */
  #canvasColor(value: string | null | undefined) {
    if (!value || value === 'none') return null;
    const resolved = this.#map.scene.color(value);
    if (!resolved || resolved.opacity === 0) return null;
    const { r, g, b } = resolved.color.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
    const [R, G, B] = [r, g, b].map((c) => Math.round(c * 255));
    return `rgb(${R} ${G} ${B} / ${resolved.opacity})`;
  }

  /**
   * Beneath the layers: over terrain, the ground solid unless said otherwise (with a style, as its
   * background is, else as the page's surface)
   */
  readonly #background = $derived.by(
    () =>
      this.#options.background ??
      (this.#options.terrain && !this.#options.styled
        ? 'var(--color-surface-100, white)'
        : undefined)
  );

  /** How a layer draws onto the vector tiles' images: its props, and what its `class` sets */
  #toStyle(
    props: GeoTileLayerProps,
    cScale: TileMap['ctx']['cScale'],
    order: number,
    id?: string
  ): VectorTileStyle {
    const { layer, filter, fill, stroke } = props;
    // As CSS does in core's layers: a fill or stroke its classes set over its props', and a
    // `--fill-color` / `--stroke-color` they set under them
    const style = this.#map.scene.style(props.class);
    const color = (prop: typeof fill, f: VectorTileFeature) =>
      prop == null ? null : resolveColorProp(prop, f, cScale);
    const opacity = (props.opacity ?? 1) * (style?.opacity ?? 1);
    return {
      id,
      order,
      layers: layer == null ? null : Array.isArray(layer) ? layer : [layer],
      filter,
      paint: (f, kind) => ({
        fill:
          kind === 'line'
            ? null
            : this.#canvasColor(
                style?.fillSet ? style.fill : (color(fill, f) ?? style?.fill ?? areaFill)
              ),
        stroke: style?.strokeNone
          ? null
          : this.#canvasColor(
              style?.strokeSet
                ? style.stroke
                : (color(stroke, f) ?? style?.stroke ?? (kind === 'line' ? lineStroke : null))
            ),
      }),
      strokeWidth: props.strokeWidth ?? style?.strokeWidth ?? 1,
      strokeGap: props.strokeGapWidth,
      dash: dashOf(props.strokeDasharray ?? style?.strokeDasharray),
      cap: props.strokeLinecap,
      fillOpacity: (props.fillOpacity ?? 1) * opacity,
      strokeOpacity: (props.strokeOpacity ?? 1) * opacity,
    };
  }

  /** A style's areas stood up, in a 3D view of a flat map (else drawn onto the tiles, their tops) */
  readonly #stands = $derived.by(
    () => !!this.#map.ctx.view && !this.#options.terrain && !this.#map.sphere
  );

  /**
   * How the vector tiles' images are drawn, at a tile's zoom (as a style's 512 pixel tiles' zoom):
   * the style's layers (at that zoom), then each `GeoTileLayer`'s, or the default look
   */
  readonly #lookAt = $derived.by((): ((zoom: number) => VectorTileLook) | null => {
    const { ctx, scene } = this.#map;
    const { styled, layers } = this.#options;
    if (this.#options.unstyled) return null;
    const cScale = ctx.cScale;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    scene.themeVersion;
    const drawn = layers.length || styled ? layers : defaultLayers;
    // (Those standing their areas up draw them themselves), after all the style's
    const from = styled;
    const after = from?.style.layers.length ?? 0;
    const own = drawn
      .filter((props) => props.z == null)
      .map((props, i) => this.#toStyle(props, cScale, after + i));
    const stand = this.#stands;
    const under = this.#background;
    const elevated = this.#options.terrain;
    const byZoom = new Map<number, VectorTileLook>();
    return (zoom) => {
      let look = byZoom.get(zoom);
      if (look) return look;
      const styles: VectorTileStyle[] = [];
      // (Each in its place at every zoom, drawn or not: `order`)
      for (const [order, l] of (from?.layers(zoom) ?? []).entries()) {
        if (!l.drawn || l.kind === 'labels' || (l.kind === 'extrusion' && stand)) continue;
        if (l.kind === 'extrusion') {
          // Their tops
          const { layer, filter, fill, opacity } = l.props;
          styles.push(
            this.#toStyle(
              { layer, filter, fill, fillOpacity: opacity, stroke: 'none' },
              cScale,
              order
            )
          );
        } else {
          styles.push(this.#toStyle(l.props, cScale, order, l.id));
        }
      }
      styles.push(...own);
      const color =
        under ??
        from?.background(zoom) ??
        (elevated ? 'var(--color-surface-100, white)' : undefined);
      look = { styles, background: this.#canvasColor(color) };
      byZoom.set(zoom, look);
      return look;
    };
  });

  /**
   * Each look the vector tiles are drawn with, by its id in their images' keys: anew as their
   * source or layers change, so each tile's image is drawn again (the last few kept for images
   * still loading)
   */
  readonly #looks = new Map<number, (zoom: number) => VectorTileLook>();
  #looksMade = 0;
  readonly #look = $derived.by(() => {
    const lookAt = this.#lookAt;
    if (!lookAt) return 0;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [this.#options.url, this.#options.maxZoom, this.#options.format, this.#options.standing];
    const id = ++this.#looksMade;
    this.#looks.set(id, lookAt);
    for (const old of this.#looks.keys()) if (old <= id - 4) this.#looks.delete(old);
    return id;
  });

  /** The style's layers at the map's zoom */
  readonly styleLayers = $derived.by(
    () => this.#options.styled?.layers(this.#picker.styleZoom, this.#options.sprite) ?? []
  );
  /**
   * The style's areas to stand up, as `GeoTileLayer`s' props: the same as long as they read the
   * same (so their tiles' images aren't drawn again as the zoom changes within a level)
   */
  readonly #standingCache = new Map<string, { id: string; props: GeoTileLayerProps }>();
  readonly standingLayers = $derived.by(() => {
    const result: { id: string; props: GeoTileLayerProps }[] = [];
    if (!this.#stands) return result;
    for (const l of this.styleLayers) {
      if (l.kind !== 'extrusion' || !l.drawn) continue;
      const { layer, filter, fill, z, opacity } = l.props;
      const props = { layer, filter, fill, z, opacity };
      const before = this.#standingCache.get(l.id);
      const same =
        before &&
        Object.entries(props).every(([k, v]) => before.props[k as keyof typeof props] === v);
      if (!same) this.#standingCache.set(l.id, { id: l.id, props });
      result.push(this.#standingCache.get(l.id)!);
    }
    return result;
  });

  // Their images

  /**
   * Vector tiles' lines (and areas' outlines) drawn as lines over their images, their widths in
   * pixels on screen however enlarged their tiles are, as SVG's are: drawn onto the images, they'd
   * widen as the map zooms in on them, to twice as wide, then narrow at once as the next zoom's
   * tiles take their place.  On a flat map whose projection places tiles' images whole (as Web
   * Mercator does), rather than bent (ex. over terrain, or on a globe), and unlit: beneath areas
   * standing up in a 3D view, lines drawn as lines would show through their shadows
   */
  readonly drawsLines = $derived.by(
    () =>
      !this.#options.terrain &&
      !(this.#map.ctx.view && this.#options.standing) &&
      this.#map.wholeTiles
  );

  /**
   * A tile's image's key: the tile (drawn from its own vector tile, or part of an ancestor's past
   * `maxZoom`, as sharp) in the look it's drawn with (its lines drawn as lines, `l`)
   */
  keyOf(x: number, y: number, z: number) {
    return `${this.#look}${this.drawsLines ? 'l' : ''} ${z}/${x}/${y}`;
  }

  /**
   * What each vector tile's image drawn without its lines draws them from (see `linesOf`): its
   * data, and the styles drawn at any zoom from its own to the next (as their widths change)
   */
  readonly #lines = new WeakMap<
    TileImage,
    { data: VectorTileData; styles: VectorTileStyle[]; part: TilePart }
  >();

  /** Vector tiles' images drawn without a background, so see-through */
  readonly #seeThrough = new WeakSet<TileImage>();

  /** Whether an image was drawn without a background */
  isSeeThrough(image: TileImage) {
    return this.#seeThrough.has(image);
  }

  /** Vector tiles' images drawn, by key: the most recently used kept, the least dropped */
  readonly #images = new Map<string, HTMLCanvasElement>();
  readonly #loading = new Map<string, Promise<HTMLCanvasElement>>();

  /** An image drawn already */
  peek(key: string) {
    const image = this.#images.get(key);
    if (image) {
      this.#images.delete(key);
      this.#images.set(key, image);
    }
    return image;
  }

  /**
   * What each vector tile's image loading is for: drawn in its turn only if one still is, and in
   * the turns others don't want if all it's for is `later` (see `ahead`)
   */
  readonly #wanted = new Map<string, Set<{ wanted: () => boolean; later: boolean }>>();

  /** Draw an image (see `keyOf`), in its turn.  `wanted` until the view's left it. */
  load(key: string, wanted?: () => boolean, later = false): Promise<HTMLCanvasElement> {
    const image = this.peek(key);
    if (image) return Promise.resolve(image);
    let wanters = this.#wanted.get(key);
    if (!wanters) this.#wanted.set(key, (wanters = new Set()));
    // (Wanted by whatever asks without saying)
    wanters.add({ wanted: wanted ?? (() => true), later });
    let promise = this.#loading.get(key);
    if (promise) return promise;
    const stillWanted = () => [...wanters].some(({ wanted }) => wanted());
    const onlyLater = () => [...wanters].every((wanter) => wanter.later || !wanter.wanted());
    const [id, coords] = key.split(' ');
    const [z, x, y] = coords.split('/').map(Number);
    const withLines = id.endsWith('l');
    // At the style's zoom for a tile `tileSize` pixels across
    const lookAt = this.#looks.get(parseInt(id));
    const drawn = lookAt?.(z + Math.log2(this.#options.tileSize / 512));
    if (!drawn) return Promise.reject(new Error(`No longer drawn: ${key}`));
    const { url, format, maxZoom, tileSize } = this.#options;
    const part = ancestor([x, y, z], maxZoom);
    // Sharp on screen: about `tileSize` pixels across there
    const pixels = Math.min(1024, Math.round(tileSize * (window.devicePixelRatio || 1)));
    const dataUrl = url(...part.tile);
    promise = loadVectorTileData(dataUrl, part.tile, format)
      .then(async (data) => {
        // Drawn in its turn (see `nextTurn`), unless the view's left it by then
        await nextTurn(stillWanted, { later: onlyLater() });
        const canvas = drawVectorTile(data, drawn, part, pixels, pixels / tileSize, !withLines);
        if (withLines) {
          // Those drawn from its zoom to the next, once each (ex. minor streets as they appear)
          const styles = new Map<unknown, VectorTileStyle>();
          const upTo = lookAt?.(z + Math.log2(tileSize / 512) + 0.999)?.styles ?? [];
          for (const style of [...drawn.styles, ...upTo])
            if (!styles.has(style.id ?? style)) styles.set(style.id ?? style, style);
          const ordered = [...styles.values()].sort((a, b) => a.order - b.order);
          this.#lines.set(canvas, { data, styles: ordered, part });
        }
        if (!drawn.background) this.#seeThrough.add(canvas);
        return canvas;
      })
      .then((canvas) => {
        this.#images.set(key, canvas);
        // Those drawn now (held by their textures anyway), and as many again of those the view
        // left, so turning back to them draws none again
        const keep = this.#options.kept + 48;
        while (this.#images.size > keep) this.#images.delete(this.#images.keys().next().value!);
        return canvas;
      })
      .finally(() => {
        this.#loading.delete(key);
        this.#wanted.delete(key);
      });
    this.#loading.set(key, promise);
    return promise;
  }

  /**
   * A tile's image drawn from a coarser one's data (`from`, whose own image is drawn), until its own
   * is: its lines as wide as they'll be, where part of that image enlarged would show them many
   * times as wide for a moment (ex. zooming out).  `null` with lines drawn as lines, which stay
   * their width, or without the data any more.
   */
  standIn(tile: Tile, from: Tile) {
    if (this.drawsLines) return null;
    const { url, maxZoom, tileSize } = this.#options;
    const part = ancestor(tile, Math.min(from[2], maxZoom));
    const data = getCachedVectorTile(url(...part.tile));
    const look = data && this.#lookAt?.(from[2] + Math.log2(tileSize / 512));
    if (!look) return null;
    // (Soon replaced, so a pixel for each on screen will do)
    const pixels = Math.min(512, tileSize);
    const canvas = drawVectorTile(data, look, part, pixels, pixels / tileSize);
    if (!look.background) this.#seeThrough.add(canvas);
    return canvas;
  }

  // Their lines

  /**
   * A vector tile's lines over a tile drawn from it (see `drawsLines`): a style's lines each, in
   * the tile's own coordinates (`[0, 1]` across and down), placed by `placeLines`.  In front of its
   * image, drawn after every tile's (where theirs show), a style's over those before it.  Where a
   * style's lines cross or meet, each pixel blended once (as a canvas strokes a path), so a
   * translucent line doesn't darken where its segments overlap.
   */
  linesOf(entry: Entry) {
    const from = entry.image && this.#lines.get(entry.image);
    if (!from) return null;
    // The tile's part of its image's part of the vector tile
    const { u0, v0, size } = entry.imagePart;
    const part = {
      u0: from.part.u0 + u0 * from.part.size,
      v0: from.part.v0 + v0 * from.part.size,
      size: from.part.size * size,
    };
    const result = new Group();
    result.matrixAutoUpdate = false;
    // The tile's plane, found once a frame for all its lines
    const plane: LinePlane = { value: new Vector4() };
    let planeAt = -1;
    for (const style of from.styles) {
      const lines = vectorTileLines(from.data, style, part);
      if (!lines) continue;
      const { segments } = lines;
      const positions = new Float32Array((segments.length / 2) * 3);
      for (let i = 0, j = 0; i < segments.length; i += 2, j += 3) {
        positions[j] = segments[i];
        positions[j + 2] = segments[i + 1];
      }
      const geometry = new LineSegmentsGeometry();
      geometry.setPositions(positions);
      geometry.setColors(lines.colors);
      setLineAlphas(geometry, lines.alphas);
      const material = new LineMaterial({
        vertexColors: true,
        transparent: true,
        // Each pixel once: a style's lines at one depth, its later ones failing where it's drawn
        depthWrite: true,
        depthFunc: LessDepth,
      });
      useLineAlphas(material);
      // In front of the tile, and of the styles before it: in other tiles too, whichever of them
      // each has lines of, where one's reach past its edge (a map style's, then `GeoTileLayer`s')
      useLinePlane(material, plane, style.order);
      if (lines.caps) {
        setLineCaps(geometry, lines.caps);
        useLineCaps(material);
      }
      const object = new LineSegments2(geometry, material);
      object.userData.style = style;
      object.userData.zoom = entry.tile[2];
      const before = object.onBeforeRender;
      // (Called with the camera too, as any object's, though `LineSegments2` is typed without it)
      (object as Object3D).onBeforeRender = (renderer, _scene, camera) => {
        before.call(object, renderer);
        if (planeAt === renderer.info.render.frame) return;
        planeAt = renderer.info.render.frame;
        setLinePlane(plane, object.matrixWorld, camera, renderer);
      };
      if (lines.distances) {
        material.dashed = true;
        setLineDistances(geometry, lines.distances);
      }
      // After every tile (fading in or not), so each tile's lines show only where it does, and
      // in their styles' order across tiles (a map style's, then its `GeoTileLayer`s')
      object.renderOrder = -0.4 + Math.min(style.order, 30000) * 1e-5;
      // (The tile's picked rather than its lines)
      object.raycast = () => {};
      this.#lookLines(object);
      result.add(object);
    }
    return result;
  }

  /**
   * A map style's lines' widths, dashes and opacities at its zoom now (as the core `GeoTile` draws
   * them), by its layers' ids: so they widen as the map zooms in, as its own tiles' don't.  Dashes
   * in pixels of the map as large as it is at zoom 0 (its tiles 512 across): those of the map stay
   * the same between zoom levels.
   */
  readonly #lineLooks = $derived.by(() => {
    const result = new Map<string, { width: number; opacity: number; dash: number[] | null }>();
    if (!this.drawsLines) return result;
    const scale = 2 ** this.#picker.styleZoom;
    for (const l of this.styleLayers) {
      if (l.kind !== 'line' && l.kind !== 'fill') continue;
      const props = l.props as GeoTileLayerProps;
      result.set(l.id, {
        width: l.drawn ? (props.strokeWidth ?? 1) : 0,
        opacity: (props.strokeOpacity ?? 1) * (props.opacity ?? 1),
        dash: dashOf(props.strokeDasharray)?.map((d) => d / scale) ?? null,
      });
    }
    return result;
  });

  /** A style's lines at their width and opacity now (see `#lineLooks`), and `opacity` */
  #lookLines(object: Object3D) {
    const lines = object as LineSegments2;
    const style = lines.userData.style as VectorTileStyle;
    const now = style.id ? untrack(() => this.#lineLooks).get(style.id) : undefined;
    const width = now?.width ?? style.strokeWidth;
    const alpha = (now?.opacity ?? style.strokeOpacity) * untrack(() => this.#options.opacity);
    const material = lines.material;
    material.linewidth = width;
    material.opacity = alpha;
    lines.visible = width > 0 && alpha > 0;
    if (style.dash) {
      // A map style's as shares of the tile (as its lines are measured), to stay where they are
      // along it however large it's drawn; others in screen pixels (see `placeLines`)
      const tile = now?.dash ? 512 / 2 ** (lines.userData.zoom as number) : 1;
      const [dash, gap = dash] = now?.dash ?? style.dash;
      material.dashSize = dash / tile;
      material.gapSize = gap / tile;
      lines.userData.dashesInTile = !!now?.dash;
    }
  }

  /** Draw tiles' lines as they look now, and as that changes: called from an effect */
  followLines(entries: Iterable<Entry>) {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [this.#lineLooks, this.#options.opacity];
    untrack(() => {
      for (const entry of entries)
        entry.lines?.children.forEach((object) => this.#lookLines(object));
    });
    this.#map.scene.invalidate();
  }

  /** A tile's lines placed with it: its corners where the projection puts them */
  placeLines(entry: Entry) {
    const lines = entry.lines;
    if (!lines) return;
    const [x, y, z] = entry.tile;
    const place = this.#map.placer();
    const at = (u: number, v: number) => place(tileLongitude(x + u, z), tileLatitude(y + v, z), 0);
    const [ax, ay, az] = at(0, 0);
    const [bx, by, bz] = at(1, 0);
    const [cx, cy, cz] = at(0, 1);
    // From `[u, 0, v]` to the scene (as the mesh's own coordinates)
    lines.matrix.set(
      bx - ax,
      0,
      cx - ax,
      ax,
      by - ay,
      1,
      cy - ay,
      ay,
      bz - az,
      0,
      cz - az,
      az,
      0,
      0,
      0,
      1
    );
    lines.matrixWorldNeedsUpdate = true;
    // Dashes in screen pixels: the pixels across the tile on screen (where the view's fitted)
    const pixels = Math.hypot(bx - ax, bz - az) / (this.#map.scene.unit || 1);
    for (const object of lines.children) {
      const material = (object as LineSegments2).material;
      if (material.dashed) material.dashScale = object.userData.dashesInTile ? 1 : pixels;
    }
  }

  /** A tile's lines shown only where it is, ranked `rank` over those beneath it */
  rankLines(entry: Entry, rank: number) {
    for (const object of entry.lines?.children ?? []) {
      const material = (object as LineSegments2).material;
      material.stencilWrite = true;
      material.stencilRef = rank;
      material.stencilFunc = EqualStencilFunc;
      material.stencilZPass = material.stencilFail = material.stencilZFail = KeepStencilOp;
    }
  }

  // Their data, for names and areas standing up

  /**
   * The deepest zoom names are taken from in a 3D view: no deeper than the map's zoom (the
   * style's, `floor`ed)
   */
  readonly #labelZoom = $derived.by(() =>
    this.#map.ctx.view
      ? Math.max(0, Math.floor(this.#picker.styleZoom + Math.log2(512 / this.#options.tileSize)))
      : Infinity
  );

  /** The service's tiles under the view, once each: a tile's own, or its ancestor at `zoom` */
  #tilesUpTo(zoom: number) {
    const { tiles, maxZoom, url } = this.#options;
    const wanted = new Map<string, Tile>();
    for (const tile of tiles) {
      const { tile: dataTile } = ancestor(tile, Math.min(maxZoom, zoom));
      wanted.set(url(...dataTile), dataTile);
    }
    return wanted;
  }

  /** Those areas standing up are drawn from (the sharpest there are) */
  readonly #standWanted = $derived.by(() =>
    this.#options.standing ? this.#tilesUpTo(Infinity) : new Map<string, Tile>()
  );
  /**
   * Those names are taken from, and the zoom each stands for (past the service's deepest, where
   * it's overscaled): in a 3D view, each tile's parent (those drawn are half the style's size on
   * screen, for sharper images) and no deeper than `#labelZoom`, so coarser in the distance, with
   * fewer names
   */
  readonly #labelTiles = $derived.by(() => {
    const { tiles, maxZoom, url, zoomDelta } = this.#options;
    const { ctx } = this.#map;
    const wanted = new Map<string, Tile>();
    const zooms = new Map<string, number>();
    if (!this.#options.wantsData) return { wanted, zooms };
    for (const tile of tiles) {
      const zoom = ctx.view
        ? Math.max(0, Math.min(this.#labelZoom, tile[2] - 1 - zoomDelta))
        : tile[2];
      const { tile: dataTile } = ancestor(tile, Math.min(maxZoom, zoom));
      const key = url(...dataTile);
      wanted.set(key, dataTile);
      zooms.set(key, Math.max(zooms.get(key) ?? 0, zoom));
    }
    return { wanted, zooms };
  });
  /** Both, to load */
  readonly #dataWanted = $derived.by(
    () => new Map([...this.#standWanted, ...this.#labelTiles.wanted])
  );

  /** Their data, as it arrives (those the view has left let go of) */
  readonly #data = new Map<string, VectorTileData>();
  #dataVersion = $state(0);
  /** Those of it that couldn't be loaded, and why */
  readonly #dataFailed = new Map<string, Error>();

  /** Whether any of it is still loading, or why it couldn't be (as it is now, not followed) */
  get busy() {
    const wanted = untrack(() => this.#dataWanted);
    return [...wanted.keys()].some((key) => !this.#data.has(key) && !this.#dataFailed.has(key));
  }
  get errors() {
    return [...this.#dataFailed.values()];
  }

  /** Load the data wanted, and let go of the rest: called from an effect, till its cleanup */
  loadData() {
    const wanted = this.#dataWanted;
    let current = true;
    const { format } = this.#options;
    for (const key of [...this.#data.keys()]) if (!wanted.has(key)) this.#data.delete(key);
    this.#dataFailed.clear();
    // Those loaded already (for their tiles' images) all arrive at once.  With areas to stand up
    // (ex. buildings), one is taken at a time, each in its turn with what's drawn from it, rather
    // than all in one long frame.  For names alone, they're all taken together, to place them once
    const arrived: [string, VectorTileData][] = [];
    let taking = false;
    const take = async () => {
      if (taking) return;
      taking = true;
      while (arrived.length) {
        await nextTurn();
        // (Those wanted since load it again, from what's cached)
        if (!current) return;
        const taken = arrived.splice(0, this.#options.standing ? 1 : arrived.length);
        for (const [key, data] of taken) this.#data.set(key, data);
        this.#dataVersion++;
        flushSync();
      }
      taking = false;
    };
    for (const [key, tile] of wanted) {
      if (this.#data.has(key)) continue;
      loadVectorTileData(key, tile, format)
        .then((data) => {
          arrived.push([key, data]);
          return take();
        })
        .catch((error) => {
          if (current) this.#dataFailed.set(key, loadError(error, `tile ${key}`));
        });
    }
    return () => {
      current = false;
    };
  }

  /**
   * Each wanted tile's data, or until it arrives (as the core `GeoTile` draws them), that of a
   * loaded ancestor (zoomed in), else of those it holds a zoom down (zoomed out): so labels and
   * areas standing up stay as the map zooms past a tile's zoom, rather than leaving as their tiles
   * do and coming back as the next zoom's arrive
   */
  #dataOf(wanted: Map<string, Tile>): GeoTileData[] {
    const { url, maxZoom } = this.#options;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.#dataVersion;
    const result = new Map<string, GeoTileData>();
    const cached = (tile: Tile) => {
      const key = url(...tile);
      const data = this.#data.get(key) ?? getCachedVectorTile(key);
      return data ? { key, tile, data } : null;
    };
    for (const [key, tile] of wanted) {
      const data = this.#data.get(key);
      if (data) {
        result.set(key, { key, tile, data });
        continue;
      }
      const [x, y, z] = tile;
      let found = false;
      for (let d = 1; d <= Math.min(4, z) && !found; d++) {
        const from = cached([x >> d, y >> d, z - d]);
        if (from) {
          result.set(from.key, from);
          found = true;
        }
      }
      if (found || z >= maxZoom) continue;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const from = cached([x * 2 + dx, y * 2 + dy, z + 1]);
        if (from) result.set(from.key, from);
      }
    }
    return [...result.values()];
  }

  /** The vector tiles areas standing up are drawn from, once loaded */
  readonly standData = $derived.by(() => this.#dataOf(this.#standWanted));
  /** The vector tiles names are taken from, once loaded (see `GeoTileLayers.labelData`) */
  readonly labelData = $derived.by(() =>
    this.#dataOf(this.#labelTiles.wanted).map((data) => ({
      ...data,
      zoom: this.#labelTiles.zooms.get(data.key) ?? data.tile[2],
    }))
  );

  /**
   * The feature of one of `layers` drawn at a longitude / latitude
   * on a tile, the top layer's first: an area it's in, or a line within a few pixels
   */
  featureAt([x, y, z]: Tile, longitude: number, latitude: number, layers: GeoTileLayerProps[]) {
    const { url, maxZoom, tileSize } = this.#options;
    const part = ancestor([x, y, z], maxZoom);
    const data = getCachedVectorTile(url(...part.tile));
    if (!data) return undefined;
    const [px, py, pz] = part.tile;
    // Where in the data's tile, as a share of it across
    const [wx, wy] = mercatorWorld(longitude, latitude);
    const [u, v] = [wx * 2 ** pz - wrapTileColumn(px, pz), wy * 2 ** pz - py];
    for (let i = layers.length - 1; i >= 0; i--) {
      const props = layers[i];
      const { layer } = props;
      const names = layer == null ? Object.keys(data) : Array.isArray(layer) ? layer : [layer];
      for (let n = names.length - 1; n >= 0; n--) {
        const tileLayer = data[names[n]];
        if (!tileLayer) continue;
        const { extent } = tileLayer;
        // A line's reach, half its width (a few pixels at least), the tile about `tileSize` across
        const reach =
          (Math.max((props.strokeWidth ?? 1) / 2, 3) * extent) / (tileSize * 2 ** (z - pz));
        const feature = vectorTileFeatureAt(tileLayer, u * extent, v * extent, reach, props.filter);
        if (feature) return { feature, props };
      }
    }
    return undefined;
  }
}
