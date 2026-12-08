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
  import { getChartContext, getTextRect, getTextStyle, resolveColorProp } from 'layerchart';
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
  import { glyphsAlongPath } from 'layerchart/utils/path';
  import { getStringWidth } from 'layerchart/utils/string';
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

  /**
   * Pixels between the spots along a line its label is tried at, and between those of the same name
   * in a tile, at least, on a tile at its own zoom (as the core `GeoTileLabels`)
   */
  const lineSpacing = 250;

  type Candidate = {
    key: string;
    text: string;
    feature: VectorTileFeature;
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
   * `lineSpacing` to another in the tile (see `spaceAnchors`).
   */
  function tileCandidates(tile: GeoTileData['tile'], data: VectorTileData): Candidate[] {
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const found = new Map<string, Candidate>();
    // `lineSpacing` apart on a tile at its own zoom, as a share of it
    const tileSize = layers?.tileSize ?? 512;
    const anchorSpacing = lineSpacing / tileSize;
    const lines: { candidate: Candidate; piece: number[] }[] = [];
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
        if (feature.type === 'Polygon') continue;
        if (filter && !filter(feature)) continue;
        const raw = textOf(feature);
        if (raw == null || raw === '') continue;
        const text = String(raw);
        for (const part of feature.geometry) {
          if (feature.type === 'Point') {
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
                text,
                feature,
                coordinates: lonLat([px, py]),
                line: false,
                past: past ? [wx, wy] : undefined,
              });
            }
          } else {
            const shares = Array.from(part, (n) => n / extent);
            for (const piece of clipLine(shares, 0, 0, 1, 1)) {
              const key = `${name}|${text}|${world(piece[0], piece[1])}`;
              if (found.has(key)) continue;
              const candidate: Candidate = {
                key,
                text,
                feature,
                coordinates: lonLat(piece),
                line: true,
                anchors: anchorsAlongLine(piece, anchorSpacing),
              };
              found.set(key, candidate);
              lines.push({ candidate, piece });
            }
          }
        }
      }
    }
    const spaced = spaceAnchors(
      lines.map(({ candidate, piece }) => {
        const rect = sizes(candidate.text);
        return {
          text: candidate.text,
          points: piece,
          anchors: candidate.anchors!,
          width: rect.width / tileSize,
          height: rect.height / tileSize,
        };
      }),
      anchorSpacing
    );
    lines.forEach(({ candidate }, i) => (candidate.anchors = spaced[i]));
    return [...found.values()].filter((candidate) => !candidate.line || candidate.anchors!.length);
  }

  /** Each tile's (by its data), found once while what picks them stays the same */
  const byTile = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [layer, filter, value, layers?.tileSize, sizes];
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
    const tiles = layers?.data ?? [];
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
    for (const { tile, data } of tiles) {
      let byId = cache.get(data);
      if (!byId) cache.set(data, (byId = new Map()));
      const id = tile.join('/');
      let list = byId.get(id);
      if (!list) byId.set(id, (list = tileCandidates(tile, data)));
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
    return getTextStyle(ctx.containerRef, `lc-text ${className}`, fontSize);
  });

  /** Each text's box about its middle, measured once */
  const sizes = $derived.by(() => {
    const font = style;
    const cache = new Map<string, ReturnType<typeof getTextRect>>();
    return (text: string) => {
      let rect = cache.get(text);
      if (!rect) {
        rect = getTextRect(text, 0, 0, {
          style: font,
          textAnchor: 'middle',
          verticalAnchor: 'middle',
        });
        cache.set(text, rect);
      }
      return rect;
    };
  });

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
    /** Where it would be on screen, to be kept from overlapping others */
    collision: LabelCandidate;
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
      const size = sizeOf(candidate.text);
      if (!candidate.line) {
        const [x, y, z] = points;
        const at = toScreen(x, y, z, false);
        if (!at) continue;
        const rect = { ...size, x: at.x + size.x, y: at.y + size.y };
        // Drawn while any of it is on screen: cut off at its edge as the map moves, as the tiles
        // are, rather than gone as soon as it reaches it.  Placed (to keep others from it) a while
        // past it too.
        const past = (margin: number) =>
          rect.x + rect.width <= -margin ||
          rect.y + rect.height <= -margin ||
          rect.x >= width + margin ||
          rect.y >= height + margin;
        if (past(offscreenMargin)) continue;
        found.push({
          candidate,
          key: candidate.key,
          at,
          point: [x, y, z],
          // (Ties placed the same however the map moves, not by which tiles come first)
          collision: {
            boxes: rect,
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

    return found;
  });

  /** Where labels are kept from overlapping: its `GeoTile`'s, with its other `GeoTileLabels`' */
  const own = layers ? undefined : new LabelCollisions();
  const collisions = $derived(own ?? layers?.collisions(() => new LabelCollisions()));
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
    const measure = (text: string) => getStringWidth(text.replace(/ /g, '\u00a0'), font) ?? 0;
    const halos: SceneLabel[] = [];
    const letters: SceneLabel[] = [];
    for (const { candidate, key, along, point: at, collision } of kept) {
      const { feature } = candidate;
      const look = {
        class: className,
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
      if (at) {
        const [x, y, z] = at;
        letters.push({ ...look, ...halo, key: candidate.key, x, y, z, text: candidate.text });
        continue;
      }
      // Letter by letter along the line on screen, each turned the way it runs; all the halos
      // beneath all the letters, so one's halo doesn't cut into the next
      const glyphs = glyphsAlongPath(linePath(along!), candidate.text, {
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
    return [...halos, ...letters];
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
