<script lang="ts" module>
  import type { GeoTileLabelsProps } from 'layerchart/geo';
</script>

<!--
  @component
  Labels a `GeoTile`'s vector tile points (ex. places, peaks) and lines (ex. streets) over a
  `WebGL` scene, as the core `GeoTileLabels` does: facing the viewer at their points (on the
  terrain, or the globe), a line's name along it as it runs on screen, the same size however near,
  those overlapping a higher `priority` one on screen left out.
-->
<script lang="ts">
  import { getChartContext, getTextStyle, resolveColorProp } from 'layerchart';
  import {
    LabelCollisions,
    offscreenMargin,
    type LabelCandidate,
  } from 'layerchart/utils/labelCollisions.svelte';
  import { fontsLoaded } from 'layerchart/utils/fonts.svelte';
  import {
    anchorsAlongLine,
    boxesAlongLine,
    clipLine,
    linePath,
    placeAtAnchors,
    spaceAnchors,
  } from 'layerchart/utils/lineLabel';
  import { LabelIds } from 'layerchart/utils/labelIds';
  import { glyphsAlongPath } from 'layerchart/utils/path';
  import {
    drawnParts,
    layoutBoxes,
    moveBoxes,
    pointLabelLayouts,
    type PointLabelIcon,
    type PointLabelLayout,
  } from 'layerchart/utils/pointLabel';
  import {
    defaultLineSpacing,
    comesInto,
    labelLineHeight,
    labelSpacing,
    tileLabelLines,
    tileLabelSizes,
    tileLabelText,
    type TileLabelLine,
  } from 'layerchart/utils/tileLabels';
  import { getStringWidth, getStringWidthAtAnySize } from 'layerchart/utils/string';
  import {
    vectorTileLabelPriority,
    type VectorTileData,
    type VectorTileFeature,
  } from 'layerchart/utils/vectorTile';
  import { Vector3 } from 'three';
  import { getSceneContext, type SceneLabel } from '../../contexts/scene.svelte.js';
  import { getGeoTileLayers, type GeoTileData } from '../GeoTile/GeoTileLayers.js';
  import { getSphere } from '../../utils/globe.js';
  import { placer } from '../../utils/marks.js';
  import { tileLatitude, tileLongitude } from '../../utils/tiles.js';

  let props: GeoTileLabelsProps = $props();

  const ctx = getChartContext();
  const scene = getSceneContext();
  const layers = getGeoTileLayers();
  if (!layers) {
    console.warn('GeoTileLabels: draw it in a `GeoTile` with a vector `format` (ex. `"mvt"`)');
  }
  // Its `GeoTile` loads the tiles' data for it
  $effect(() => layers?.want());

  const sphere = $derived(getSphere(ctx));
  const className = $derived(['lc-geo-tile-labels-text', props.class].filter(Boolean).join(' '));
  /**
   * Its props, each its own: changing only as their values do (a map style's names get a new props
   * object each time its zoom changes, as the camera moves, most of them the same as before)
   */
  const layer = $derived(props.layer);
  const filter = $derived(props.filter);
  const value = $derived(props.value ?? 'name');
  const priority = $derived(props.priority);
  const fontSize = $derived(props.fontSize);
  const fill = $derived(props.fill);
  const stroke = $derived(props.stroke);
  const strokeWidth = $derived(props.strokeWidth ?? 3);
  const opacity = $derived(props.opacity);
  /** Whether its text can be seen (else it's as if it had none: ex. a style's fading in, by zoom) */
  const texted = $derived((props.opacity ?? 1) > 0);
  const width = $derived(props.width);
  const spacing = $derived(props.spacing ?? defaultLineSpacing);
  const inline = $derived(props.style);
  const parts = $derived(typeof props.occlude === 'object' ? props.occlude : undefined);
  const placement = $derived(props.placement);
  const dx = $derived(props.dx);
  const dy = $derived(props.dy);
  const textAnchor = $derived(props.textAnchor);
  const icon = $derived(props.icon);

  type Candidate = {
    key: string;
    /** What tells it from labels near it that it's not: its layer and text (and if a line's) */
    group: string;
    text: string;
    feature: VectorTileFeature;
    /** Its icon: at its point, or at spots along its line (its text over it), not lying along it */
    icon: PointLabelIcon | null;
    /** Its point, or its line's points: longitude / latitude pairs */
    coordinates: number[];
    line: boolean;
    /** A line's spots to try its label at, fixed on it as the map moves (from `anchorsAlongLine`) */
    anchors?: number[];
    /**
     * A point past the tile's own square (as services repeat their neighbors' near a tile's
     * edge): where it is, as shares of the world across and down, labeled from this tile only
     * where no tile under the view has it
     */
    past?: [number, number];
  };

  /**
   * A tile's points and lines to label: each in its own square (as neighbors repeat those near
   * their edges), and points past it (see `past`), once, with where it is on Earth.  A line's
   * label is tried only at the spots along it it fits at, those of a name no nearer than
   * half `spacing` to another in the tile (see `spaceAnchors`).
   */
  function tileCandidates({ tile, data, zoom = tile[2] }: GeoTileData): Candidate[] {
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const iconOf = icon;
    const found = new Map<string, Candidate>();
    // `spacing` apart on a tile at its own zoom, as a share of it
    // (Larger past the service's deepest zoom, so its lines have room for as many as they're drawn
    // with)
    const tileSize = (layers?.tileSize ?? 512) * 2 ** Math.max(0, zoom - tile[2]);
    const anchorSpacing = spacing / tileSize;
    const [tx, ty, tz] = tile;
    // (Keyed as the core `GeoTileLabels` keys them: where they are as a share of the world)
    const world = (px: number, py: number) =>
      `${((tx + px) / 2 ** tz).toFixed(6)},${((ty + py) / 2 ** tz).toFixed(6)}`;
    const lonLat = (shares: number[]) =>
      shares.map((n, i) => (i % 2 ? tileLatitude(ty + n, tz) : tileLongitude(tx + n, tz)));
    for (const name of names ?? Object.keys(data)) {
      const tileLayer = data[name];
      if (!tileLayer) continue;
      const extent = tileLayer.extent;
      for (const feature of tileLayer.features) {
        if (feature.type !== 'Point') continue;
        if (filter && !filter(feature)) continue;
        const text = tileLabelText(feature, value);
        const featureIcon = iconOf?.(feature) ?? null;
        if (!text && !featureIcon) continue;
        for (const part of feature.geometry) {
          for (let i = 0; i < part.length; i += 2) {
            const px = part[i] / extent;
            const py = part[i + 1] / extent;
            const past = px < 0 || px >= 1 || py < 0 || py >= 1;
            const [wx, wy] = [(tx + px) / 2 ** tz, (ty + py) / 2 ** tz];
            // (Not one past the world's edge: the other side's, as a tile there repeats it)
            if (wx < 0 || wx >= 1 || wy < 0 || wy >= 1) continue;
            const key = `${name}|${text}|${world(px, py)}`;
            if (found.has(key)) continue;
            found.set(key, {
              key,
              group: `${name}|${text}`,
              text,
              feature,
              icon: featureIcon,
              coordinates: lonLat([px, py]),
              line: false,
              past: past ? [wx, wy] : undefined,
            });
          }
        }
      }
    }

    const lines: { candidate: Candidate; piece: number[]; width: number; height: number }[] = [];
    for (const { name, text, feature, icon: own, points } of joined(data)) {
      const size = sizes(text, true);
      const rect = {
        width: Math.max(size.width, own?.width ?? 0) / tileSize,
        height: Math.max(size.height, own?.height ?? 0) / tileSize,
      };
      for (const piece of clipLine(points, 0, 0, 1, 1)) {
        const key = `${name}|${text}|${world(piece[0], piece[1])}`;
        if (found.has(key)) continue;
        const candidate: Candidate = {
          key,
          group: `${name}|${text}|line`,
          text,
          feature,
          icon: own,
          coordinates: lonLat(piece),
          line: true,
          // (Half of it in from the tile's edge, where the line comes in from the tile beside it)
          anchors: anchorsAlongLine(
            piece,
            labelSpacing(anchorSpacing, rect.width),
            comesInto(piece, 0, 0, 1, 1)
          ),
        };
        found.set(key, candidate);
        lines.push({ candidate, piece, ...rect });
      }
    }
    const spaced = spaceAnchors(
      lines.map(({ candidate, piece, width, height }) => ({
        text: candidate.icon ? `${candidate.icon.href}|${candidate.text}` : candidate.text,
        points: piece,
        anchors: candidate.anchors!,
        width,
        height,
      })),
      // (Other lines of the name, ex. a road's other side, may be half as near)
      anchorSpacing / 2
    );
    lines.forEach(({ candidate }, i) => (candidate.anchors = spaced[i]));
    return [...found.values()].filter((candidate) => !candidate.line || candidate.anchors!.length);
  }

  /** Each tile's lines, those of a name joined: found once, until what picks them changes */
  const joined = $derived.by(() => {
    const source = { layer, filter, value, icon };
    const cache = new WeakMap<VectorTileData, TileLabelLine[]>();
    return (data: VectorTileData) => {
      let lines = cache.get(data);
      if (!lines) cache.set(data, (lines = tileLabelLines(data, source)));
      return lines;
    };
  });

  /** Each tile's (by its data), found once while what picks them stays the same */
  const byTile = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [joined, spacing, layers?.tileSize, sizes];
    // (By the tile too: one data may be several tiles', ex. a `format` giving the same for each)
    return new WeakMap<VectorTileData, Map<string, Candidate[]>>();
  });

  /**
   * The tiles' points and lines to label, once however many tiles have them (found again only for
   * tiles new to the view, as it moves)
   */
  const candidates = $derived.by((): Candidate[] => {
    const cache = byTile;
    const found = new Map<string, Candidate>();
    const tiles = layers?.labelData ?? [];
    // The tiles under the view, by zoom (each keyed by a number, quick to find), to tell whether
    // one has a spot of the world
    const byZoom = new Map<number, Set<number>>();
    for (const {
      tile: [x, y, z],
    } of tiles) {
      let set = byZoom.get(z);
      if (!set) byZoom.set(z, (set = new Set()));
      set.add(y * 2 ** z + x);
    }
    const covered = ([wx, wy]: [number, number]) => {
      for (const [z, set] of byZoom) {
        const k = 2 ** z;
        const [x, y] = [Math.floor(wx * k), Math.floor(wy * k)];
        if (x >= 0 && x < k && y >= 0 && y < k && set.has(y * k + x)) return true;
      }
      return false;
    };
    for (const labelTile of tiles) {
      const { tile, data, zoom } = labelTile;
      let byId = cache.get(data);
      if (!byId) cache.set(data, (byId = new Map()));
      const id = `${tile.join('/')}@${zoom}`;
      let list = byId.get(id);
      if (!list) byId.set(id, (list = tileCandidates(labelTile)));
      for (const candidate of list) {
        if (found.has(candidate.key)) continue;
        // (A place past its tile from the tile that has it, where one does)
        if (candidate.past && covered(candidate.past)) continue;
        found.set(candidate.key, candidate);
      }
    }
    return [...found.values()];
  });

  /** The labels' font, to measure them in */
  const style = $derived.by(() => {
    fontsLoaded();
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [ctx.containerWidth, scene.themeVersion];
    return getTextStyle(ctx.containerRef, `lc-text ${className}`, fontSize, inline);
  });

  /** Each text's box, measured once */
  const sizes = $derived(tileLabelSizes(style, width));

  /**
   * Where each is in the chart: its points on the ground (or the globe), just above it, as `x`,
   * `y`, `z` triples
   */
  const placed = $derived.by(() => {
    const place = placer(ctx, sphere);
    const ground = layers?.ground ?? (() => 0);
    return candidates.map((candidate) => {
      const { coordinates } = candidate;
      const points: number[] = [];
      for (let i = 0; i < coordinates.length; i += 2) {
        const [longitude, latitude] = [coordinates[i], coordinates[i + 1]];
        const [x, z, y] = place(longitude, latitude, ground(longitude, latitude) + 1);
        points.push(x, y, z);
      }
      return { ...candidate, points };
    });
  });

  const point = new Vector3();
  const toCamera = new Vector3();

  type Shown = {
    candidate: (typeof placed)[number];
    /** Its candidate's, and (along a line) which spot on it */
    key: string;
    /** Where its middle is on screen */
    at: { x: number; y: number };
    /** A line's, on screen: the stretch its label lies along */
    along?: number[];
    /** A point's, in the chart */
    point?: [number, number, number];
    /** Its text, on as many lines as it's wrapped to */
    text: string;
    /** The ways its text and icon may be laid out from `at` (a point's, or one with an icon) */
    layouts?: PointLabelLayout[];
    /** How large a point's reads (see `perspectiveRatio`), its `layouts` grown as much */
    scale?: number;
    /** Where it would be on screen, to be kept from overlapping others */
    collision: LabelCandidate;
    /**
     * Its spot on Earth (its point, or where it's at along its line), as a longitude / latitude,
     * and as shares of the world (across and down)
     */
    lonLat: [number, number];
    spot: [number, number];
    /** Whether it's drawn if placed (else it's past the screen: see `offscreenMargin`) */
    drawn: boolean;
  };

  /**
   * Those on screen, or near it (and facing it on a globe), and where: a line's stretches not
   * behind terrain, and points whether or not they are (see `collision.hidden`)
   */
  const shown = $derived.by((): Shown[] => {
    const rank =
      priority == null
        ? vectorTileLabelPriority
        : typeof priority === 'function'
          ? priority
          : (f: VectorTileFeature) => Number(f.properties[priority]) || 0;
    const sizeOf = sizes;
    const width = scene.width;
    const height = scene.height;
    const bounds = { width, height };
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    scene.cameraVersion;
    const camera = scene.camera;
    const center = sphere?.center;
    // Where the camera is in the chart's coordinates, for which side of the globe faces it
    const eye = camera && center ? camera.position.clone().sub(scene.root.position) : null;
    /**
     * A point of the chart on screen: `null` behind the camera, or the globe (or the terrain, unless
     * `terrain` is false, to find that only if it'd be placed)
     */
    const { clipped, project } = scene.projector();
    const toScreen = (x: number, y: number, z: number, terrain = true) => {
      if (clipped(x, y)) return null;
      if (eye && center) {
        point.set(x, z, y);
        toCamera.copy(eye).sub(point);
        if (toCamera.dot(point.set(x - center[0], z - center[1], y - center[2])) <= 0) return null;
      }
      // Behind a ridge
      if (terrain && layers?.hidden(x, y, z)) return null;
      return project(x, y, z);
    };

    const found: Shown[] = [];
    for (const candidate of placed) {
      const priority = rank(candidate.feature);
      const { points } = candidate;
      const size = sizeOf(texted ? candidate.text : '', candidate.line);
      // (Not one as yet see-through, ex. a style's fading in as the map zooms)
      const icon = candidate.icon?.opacity === 0 ? null : candidate.icon;
      if (!size.value && !icon) continue;
      const text = size.value;
      if (!candidate.line) {
        const [x, y, z] = points;
        const at = toScreen(x, y, z, false);
        if (!at) continue;
        const layouts = pointLabelLayouts(size.width, size.height, {
          placement,
          dx,
          dy,
          textAnchor,
          icon,
          occlude: parts,
        });
        // Smaller farther off, and larger nearer, through a tilted camera; and none near the
        // horizon, over 5 times as far as what the camera looks at
        const scale = scene.perspectiveRatio(x, y, z);
        if (scale < 0.6) continue;
        const placing = layoutBoxes(layouts, at.x, at.y, scale);
        const rects = [placing, ...(placing.others ?? [])].flatMap(({ boxes }) => boxes);
        // Drawn while any of it is on screen: cut off at its edge as the map moves, as the tiles
        // are, rather than gone as soon as it reaches it.  Placed (to keep others from it) a while
        // past it too.
        const past = (margin: number) =>
          rects.every(
            (rect) =>
              rect.x + rect.width <= -margin ||
              rect.y + rect.height <= -margin ||
              rect.x >= width + margin ||
              rect.y >= height + margin
          );
        if (past(offscreenMargin)) continue;
        found.push({
          candidate,
          key: candidate.key,
          at,
          point: [x, y, z],
          ...spotOf(candidate.coordinates, 0),
          text,
          layouts,
          scale,
          // (Ties placed the same however the map moves, not by which tiles come first)
          collision: {
            ...placing,
            priority,
            id: candidate.key,
            // Behind a ridge (found only for those placed otherwise: many are left out anyway)
            hidden: layers ? () => layers.hidden(x, y, z) : undefined,
          },
          drawn: !past(0),
        });
        continue;
      }
      // Along a line: each run of it on screen (from its point `start`), at the spots of the line
      // in it where the label fits
      let run = { start: 0, points: [] as number[] };
      const runs = [run];
      for (let i = 0; i < points.length; i += 3) {
        const at = toScreen(points[i], points[i + 1], points[i + 2]);
        if (at) run.points.push(at.x, at.y);
        else runs.push((run = { start: i / 3 + 1, points: [] }));
      }
      const anchors = candidate.anchors ?? [];
      for (const { start, points: line } of runs) {
        const end = start + line.length / 2 - 1;
        const inRun = anchors.filter((a) => a >= start && a <= end).map((a) => a - start);
        if (candidate.icon) {
          if (!icon) continue;
          // At spots along it, its text over its icon (ex. a road's number on its shield)
          const layouts = pointLabelLayouts(size.width, size.height, { icon, occlude: parts });
          const { width: w, height: h } = icon;
          for (const along of placeAtAnchors(line, inRun, w, h, bounds, {
            margin: offscreenMargin,
          })) {
            const key = `${candidate.key}|${(along.anchor + start).toFixed(4)}`;
            found.push({
              candidate,
              key,
              at: { x: along.x, y: along.y },
              ...spotOf(candidate.coordinates, along.anchor + start),
              text,
              layouts,
              collision: { ...layoutBoxes(layouts, along.x, along.y), priority, id: key },
              drawn: along.drawn,
            });
          }
          continue;
        }
        // (Placed a while past the screen too, as points are)
        const placements = placeAtAnchors(line, inRun, size.width, size.height, bounds, {
          margin: offscreenMargin,
        });
        for (const along of placements) {
          const key = `${candidate.key}|${(along.anchor + start).toFixed(4)}`;
          found.push({
            candidate,
            key,
            at: { x: along.x, y: along.y },
            ...spotOf(candidate.coordinates, along.anchor + start),
            text,
            along: along.points,
            collision: {
              boxes: boxesAlongLine(along.points, size.height),
              priority,
              id: key,
            },
            drawn: along.drawn,
          });
        }
      }
    }

    // Each the label of its text there before (from whichever tile), and one copy of each
    const pixels =
      layers != null ? 512 * 2 ** layers.zoom : (ctx.geo.projection?.scale() ?? 1) * 2 * Math.PI;
    const near = sameLabelPixels / pixels;
    const ids = labelIds.match(
      found.map(({ candidate, spot, key }) => ({
        group: candidate.group,
        x: spot[0],
        y: spot[1],
        id: key,
        near,
      }))
    );
    const result: Shown[] = [];
    const present = new Map<string, Shown>();
    found.forEach((item, i) => {
      const id = ids[i];
      if (id == null) return;
      const kept = { ...item, key: id, collision: { ...item.collision, id } };
      result.push(kept);
      present.set(id, kept);
    });

    // Those gone since (ex. not in a tile of the zoom now), kept at their spot while they fade
    // out, rather than gone at once
    const now = performance.now();
    const linger = occludes && collisions ? collisions.fadeDuration * 2 : 0;
    for (const [id, gone] of lastPresent) {
      if (!present.has(id) && !leaving.has(id)) leaving.set(id, { item: gone, since: now });
    }
    const keep = [];
    // (Placed from its spot on Earth each time, as the chart's coordinates change as a flat map
    // zooms)
    const place = placer(ctx, sphere);
    const ground = layers?.ground ?? (() => 0);
    for (const [id, { item, since }] of leaving) {
      const [longitude, latitude] = item.lonLat;
      const [x, z, y] = place(longitude, latitude, ground(longitude, latitude) + 1);
      const at = present.has(id) || now - since > linger ? null : toScreen(x, y, z, false);
      if (!at) {
        leaving.delete(id);
        continue;
      }
      const [mx, my] = [at.x - item.at.x, at.y - item.at.y];
      const boxes = item.collision.boxes;
      const moved = moveBoxes(Array.isArray(boxes) ? boxes : [boxes], mx, my);
      result.push({
        ...item,
        at: { x: item.at.x + mx, y: item.at.y + my },
        point: item.point && [x, y, z],
        along: item.along?.map((n, i) => n + (i % 2 ? my : mx)),
        collision: { boxes: moved, priority: -Infinity, id, leaving: true },
        drawn: !moved.every(
          (r) => r.x + r.width <= 0 || r.y + r.height <= 0 || r.x >= width || r.y >= height
        ),
      });
      keep.push({ group: item.candidate.group, x: item.spot[0], y: item.spot[1], id, near });
    }
    // (So one coming back is the same label again)
    labelIds.keep(keep);
    lastPresent = present;
    return result;
  });

  /** Its lines aligned on the side of it at its point */
  const textAlign = { start: 'left', middle: 'center', end: 'right' };

  /** Its labels' ids, kept as the tiles they come from change (see `LabelIds`) */
  const labelIds = new LabelIds();
  /** Its labels of the pass before, by id, and those since gone, fading out */
  let lastPresent = new Map<string, Shown>();
  const leaving = new Map<string, { item: Shown; since: number }>();

  /**
   * Pixels apart (on the map) a label of a text may be from one of the same text before to be that
   * label: as a tile of another zoom has it at a slightly different spot
   */
  const sameLabelPixels = 24;

  /** A spot along longitude / latitude pairs (at a point index, `i + t`), and in the world */
  function spotOf(coordinates: number[], at: number) {
    const count = coordinates.length / 2;
    const i = Math.min(Math.max(Math.floor(at), 0), Math.max(count - 2, 0));
    const t = count > 1 ? at - i : 0;
    const lon = coordinates[i * 2] + t * ((coordinates[i * 2 + 2] ?? 0) - coordinates[i * 2]);
    const lat =
      coordinates[i * 2 + 1] + t * ((coordinates[i * 2 + 3] ?? 0) - coordinates[i * 2 + 1]);
    const sin = Math.sin((lat * Math.PI) / 180);
    return {
      lonLat: [lon, lat] as [number, number],
      spot: [(lon + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)] as [
        number,
        number,
      ],
    };
  }

  /** Where labels are kept from overlapping: its `GeoTile`'s, with its other `GeoTileLabels`' */
  const own = layers
    ? undefined
    : new LabelCollisions({
        zoom: () => (ctx.geo.projection ? Math.log2(ctx.geo.projection.scale()) : 0),
      });
  const collisions = $derived(
    own ?? layers?.collisions(() => new LabelCollisions({ zoom: () => layers.zoom }))
  );
  const occludes = $derived(props.occlude !== false);
  // Placed among them (in the order declared, as each's effect runs), until it's gone
  $effect(() =>
    collisions?.add(
      () => (occludes ? shown.map((item) => item.collision) : []),
      () => (typeof props.occlude === 'object' ? props.occlude.padding : undefined) ?? 2
    )
  );

  /** Those placed (unless `occlude` is off), drawn over the scene */
  const labels = $derived.by((): SceneLabel[] => {
    // (None until where they're placed is made, rather than all of them at once)
    if (occludes && !collisions) return [];
    const placedLabels = occludes ? collisions!.placed : null;
    const kept = shown.filter(
      (item) =>
        item.drawn && (placedLabels ? placedLabels.has(item.collision) : !item.collision.hidden?.())
    );
    const cScale = ctx.cScale;
    const font = style as CSSStyleDeclaration | undefined;
    // (Spaces as non-breaking, which SVG text measuring doesn't drop from the end)
    const measure = (text: string) => {
      const line = text.replace(/ /g, '\u00a0');
      return (font ? getStringWidthAtAnySize(line, font) : getStringWidth(line)) ?? 0;
    };
    const icons: SceneLabel[] = [];
    const halos: SceneLabel[] = [];
    const letters: SceneLabel[] = [];
    for (const {
      candidate,
      key,
      along,
      point: at,
      at: onScreen,
      text,
      layouts,
      scale,
      collision,
    } of kept) {
      const { feature } = candidate;
      const look = {
        class: className,
        style: inline,
        textAnchor: 'middle' as const,
        verticalAnchor: 'middle' as const,
        fontSize,
        // Else the color its class gives it
        color: fill == null ? undefined : resolveColorProp(fill, feature, cScale),
        // (Less while fading in or out, as which are placed changes)
        opacity: (opacity ?? 1) * (placedLabels ? collisions!.opacity(collision) : 1),
      };
      const halo = {
        stroke:
          (stroke == null ? undefined : resolveColorProp(stroke, feature, cScale)) ??
          'var(--color-surface-100, light-dark(white, black))',
        strokeWidth,
      };
      if (layouts) {
        // At its point in the chart, or (along a line) on screen
        const where = at
          ? { x: at[0], y: at[1], z: at[2], scale }
          : { x: 0, y: 0, z: 0, screen: onScreen };
        const { icon } = candidate;
        const drawn = drawnParts(layouts, placedLabels ? collisions!.shown(collision) : [[0, 1]]);
        const iconOpacity = (icon?.opacity ?? opacity ?? 1) * drawn.icon;
        if (icon && iconOpacity > 0) {
          icons.push({
            ...where,
            key: `${key}:icon`,
            text: '',
            dx: icon.dx ?? 0,
            dy: icon.dy ?? 0,
            image: { href: icon.href, width: icon.width, height: icon.height },
            opacity: iconOpacity,
          });
        }
        for (const part of drawn.texts) {
          letters.push({
            ...look,
            ...halo,
            ...where,
            key: `${key}${part.key}`,
            text,
            textAnchor: part.anchor,
            style: `text-align: ${textAlign[part.anchor]}; line-height: ${labelLineHeight}; ${inline ?? ''}`,
            dx: part.x,
            dy: part.y,
            opacity: (opacity ?? 1) * part.opacity,
          });
        }
        continue;
      }
      // Letter by letter along the line on screen, each turned the way it runs; all the halos
      // beneath all the letters, so one's halo doesn't cut into the next
      const glyphs = glyphsAlongPath(linePath(along!), text, {
        offset: '50%',
        anchor: 'middle',
        measure,
      });
      glyphs.forEach((glyph, i) => {
        const placement = {
          ...look,
          key: `${key}:${i}`,
          x: 0,
          y: 0,
          z: 0,
          screen: { x: glyph.x, y: glyph.y },
          rotate: (glyph.angle * 180) / Math.PI,
          text: glyph.text,
        };
        halos.push({ ...placement, ...halo, key: `${placement.key}:halo`, fillOpacity: 0 });
        letters.push(placement);
      });
    }
    return [...icons, ...halos, ...letters];
  });

  $effect(() => scene.addLabels(labels));
</script>

<style>
  @layer components {
    /* As the core `GeoTileLabels` draws them: small text, a halo of the background around it */
    :global(:where(.lc-geo-tile-labels-text):not([font-size])) {
      font-size: 12px;
    }
    :global(:where(.lc-webgl-label.lc-geo-tile-labels-text)) {
      font-weight: 400;
      color: color-mix(in oklab, var(--color-surface-content, currentColor) 80%, transparent);
    }
  }
</style>
