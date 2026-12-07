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
  import { LabelCollisions, type LabelCandidate } from 'layerchart/utils/labelCollisions.svelte';
  import { fontsLoaded } from 'layerchart/utils/fonts.svelte';
  import { boxesAlongLine, clipLine, linePath, placeAlongLine } from 'layerchart/utils/lineLabel';
  import { glyphsAlongPath } from 'layerchart/utils/path';
  import { getStringWidth } from 'layerchart/utils/string';
  import { vectorTileLabelPriority, type VectorTileFeature } from 'layerchart/utils/vectorTile';
  import { Vector3 } from 'three';
  import { getSceneContext, type SceneLabel } from '../../contexts/scene.svelte.js';
  import { getGeoTileLayers } from '../GeoTile/GeoTileLayers.js';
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

  /** Pixels between labels of the same line's name, at least (as the core `GeoTileLabels`) */
  const lineSpacing = 250;

  type Candidate = {
    key: string;
    text: string;
    feature: VectorTileFeature;
    /** Its point, or its line's points: longitude / latitude pairs */
    coordinates: number[];
    line: boolean;
  };

  /**
   * The tiles' points and lines to label: each in its own tile's square (as neighbors repeat those
   * near their edges), once however many tiles have it, with where it is on Earth
   */
  const candidates = $derived.by((): Candidate[] => {
    const { layer, filter, value = 'name' } = props;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const found = new Map<string, Candidate>();
    for (const { tile, data } of layers?.data ?? []) {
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
                if (px < 0 || px >= 1 || py < 0 || py >= 1) continue;
                const key = `${name}|${text}|${world(px, py)}`;
                if (found.has(key)) continue;
                found.set(key, { key, text, feature, coordinates: lonLat([px, py]), line: false });
              }
            } else {
              const shares = Array.from(part, (n) => n / extent);
              for (const piece of clipLine(shares, 0, 0, 1, 1)) {
                const key = `${name}|${text}|${world(piece[0], piece[1])}`;
                if (found.has(key)) continue;
                found.set(key, { key, text, feature, coordinates: lonLat(piece), line: true });
              }
            }
          }
        }
      }
    }
    return [...found.values()];
  });

  /** The labels' font, to measure them in */
  const style = $derived.by(() => {
    fontsLoaded();
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [ctx.containerWidth, scene.themeVersion];
    return getTextStyle(ctx.containerRef, `lc-text ${className}`, props.fontSize);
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
    /** Where its middle is on screen */
    at: { x: number; y: number };
    /** A line's, on screen: the stretch its label lies along */
    along?: number[];
    /** A point's, in the chart */
    point?: [number, number, number];
    /** Where it would be on screen, to be kept from overlapping others */
    collision: LabelCandidate;
  };

  /** Those on screen (and facing it on a globe), and where */
  const shown = $derived.by((): Shown[] => {
    const { priority } = props;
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
    /** A point of the chart on screen: `null` behind the camera, or the globe */
    const { clipped, project } = scene.projector();
    const toScreen = (x: number, y: number, z: number) => {
      if (clipped(x, y)) return null;
      if (eye && center) {
        point.set(x, z, y);
        toCamera.copy(eye).sub(point);
        if (toCamera.dot(point.set(x - center[0], z - center[1], y - center[2])) <= 0) return null;
      }
      // Behind a ridge
      if (layers?.hidden(x, y, z)) return null;
      return project(x, y, z);
    };

    const found: Shown[] = [];
    for (const candidate of placed) {
      const priority = rank(candidate.feature);
      const { points } = candidate;
      const size = sizeOf(candidate.text);
      if (!candidate.line) {
        const [x, y, z] = points;
        const at = toScreen(x, y, z);
        if (!at) continue;
        const rect = { ...size, x: at.x + size.x, y: at.y + size.y };
        // Wholly on screen (not cut off at its edge)
        if (
          rect.x < 0 ||
          rect.y < 0 ||
          rect.x + rect.width > width ||
          rect.y + rect.height > height
        )
          continue;
        found.push({ candidate, at, point: [x, y, z], collision: { boxes: rect, priority } });
        continue;
      }
      // Along a line: each run of it on screen, where the label fits
      let run: number[] = [];
      const runs = [run];
      for (let i = 0; i < points.length; i += 3) {
        const at = toScreen(points[i], points[i + 1], points[i + 2]);
        if (at) run.push(at.x, at.y);
        else if (run.length) runs.push((run = []));
      }
      for (const line of runs) {
        const along = placeAlongLine(line, size.width, size.height, bounds);
        if (!along) continue;
        found.push({
          candidate,
          at: { x: along.x, y: along.y },
          along: along.points,
          collision: {
            boxes: boxesAlongLine(along.points, size.height),
            priority,
            // A line's name once in a while along it (as each tile it crosses would have it)
            repeat: { key: candidate.text, x: along.x, y: along.y, spacing: lineSpacing },
          },
        });
        break;
      }
    }

    return found;
  });

  /** Where labels are kept from overlapping: its `GeoTile`'s, with its other `GeoTileLabels`' */
  const collisions = layers ? (layers.collisions ??= new LabelCollisions()) : new LabelCollisions();
  const occludes = $derived(props.occlude !== false);
  // Placed among them now (in the order declared), until it's gone
  const remove = collisions.add(
    () => (occludes ? shown.map((item) => item.collision) : []),
    () => (typeof props.occlude === 'object' ? props.occlude.padding : undefined) ?? 2
  );
  $effect(() => remove);

  /** Those placed (unless `occlude` is off), drawn over the scene */
  const labels = $derived.by((): SceneLabel[] => {
    const { fill, stroke, strokeWidth = 3 } = props;
    const placedLabels = occludes ? collisions.placed : null;
    const kept = placedLabels ? shown.filter((item) => placedLabels.has(item.collision)) : shown;
    const cScale = ctx.cScale;
    const font = style as CSSStyleDeclaration | undefined;
    // (Spaces as non-breaking, which SVG text measuring doesn't drop from the end)
    const measure = (text: string) => getStringWidth(text.replace(/ /g, '\u00a0'), font) ?? 0;
    const halos: SceneLabel[] = [];
    const letters: SceneLabel[] = [];
    for (const { candidate, along, point: at } of kept) {
      const { feature } = candidate;
      const look = {
        class: className,
        textAnchor: 'middle' as const,
        verticalAnchor: 'middle' as const,
        fontSize: props.fontSize,
        // Else the color its class gives it
        color: fill == null ? undefined : resolveColorProp(fill, feature, cScale),
        opacity: props.opacity,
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
          key: `${candidate.key}:${i}`,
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
