<script lang="ts" module>
  import type { GeoTileLabelsProps } from 'layerchart/geo';
</script>

<!--
  @component
  Labels a `GeoTile`'s vector tile points (ex. places, peaks) over a `WebGL` scene, as the core
  `GeoTileLabels` does: facing the viewer at their points (on the terrain, or the globe), the same
  size however near, those overlapping a higher `priority` one on screen left out.
-->
<script lang="ts">
  import {
    getChartContext,
    getTextRect,
    getTextStyle,
    occlude,
    resolveColorProp,
  } from 'layerchart';
  import { fontsLoaded } from 'layerchart/utils/fonts.svelte';
  import type { VectorTileFeature } from 'layerchart/utils/vectorTile';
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

  /** OpenMapTiles' `rank` (lower first), else Shortbread's `population` (larger first) */
  function defaultPriority(feature: VectorTileFeature) {
    const { rank, population } = feature.properties;
    if (typeof rank === 'number') return -rank;
    if (typeof population === 'number') return population;
    return 0;
  }

  type Candidate = {
    key: string;
    text: string;
    longitude: number;
    latitude: number;
    feature: VectorTileFeature;
  };

  /**
   * The tiles' points to label: each in its own tile's square (as neighbors repeat those near their
   * edges), once however many tiles have it, with where it is on Earth
   */
  const candidates = $derived.by((): Candidate[] => {
    const { layer, filter, value = 'name' } = props;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const textOf =
      typeof value === 'function' ? value : (f: VectorTileFeature) => f.properties[value];
    const found = new Map<string, Candidate>();
    for (const { tile, data } of layers?.data ?? []) {
      const [tx, ty, tz] = tile;
      for (const name of names ?? Object.keys(data)) {
        const tileLayer = data[name];
        if (!tileLayer) continue;
        const extent = tileLayer.extent;
        for (const feature of tileLayer.features) {
          if (feature.type !== 'Point') continue;
          if (filter && !filter(feature)) continue;
          const text = textOf(feature);
          if (text == null || text === '') continue;
          for (const part of feature.geometry) {
            for (let i = 0; i < part.length; i += 2) {
              const px = part[i] / extent;
              const py = part[i + 1] / extent;
              if (px < 0 || px >= 1 || py < 0 || py >= 1) continue;
              // (Keyed as the core `GeoTileLabels` keys it: where it is as a share of the world)
              const scale = 2 ** tz;
              const key = `${name}|${text}|${((tx + px) / scale).toFixed(6)},${((ty + py) / scale).toFixed(6)}`;
              if (found.has(key)) continue;
              found.set(key, {
                key,
                text: String(text),
                longitude: tileLongitude(tx + px, tz),
                latitude: tileLatitude(ty + py, tz),
                feature,
              });
            }
          }
        }
      }
    }
    return [...found.values()];
  });

  /** Each text's box about its point, measured once in the labels' font */
  const sizes = $derived.by(() => {
    fontsLoaded();
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [ctx.containerWidth, scene.themeVersion];
    const style = getTextStyle(ctx.containerRef, `lc-text ${className}`, props.fontSize);
    const cache = new Map<string, ReturnType<typeof getTextRect>>();
    return (text: string) => {
      let rect = cache.get(text);
      if (!rect) {
        rect = getTextRect(text, 0, 0, { style, textAnchor: 'middle', verticalAnchor: 'middle' });
        cache.set(text, rect);
      }
      return rect;
    };
  });

  /** Where each sits in the chart: at its point, on the ground (or the globe), just above it */
  const placed = $derived.by(() => {
    const place = placer(ctx, sphere);
    const ground = layers?.ground ?? (() => 0);
    return candidates.flatMap((candidate) => {
      const { longitude, latitude } = candidate;
      const [x, z, y] = place(longitude, latitude, ground(longitude, latitude) + 1);
      return Number.isFinite(x) && Number.isFinite(y) ? [{ ...candidate, x, y, z }] : [];
    });
  });

  const point = new Vector3();
  const toCamera = new Vector3();

  /** Those on screen (and facing it on a globe), those overlapping one placed before left out */
  const labels = $derived.by((): SceneLabel[] => {
    const { priority, occlude: occludeProp = true, fill, stroke, strokeWidth = 3 } = props;
    const sizeOf = sizes;
    const width = scene.width;
    const height = scene.height;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    scene.cameraVersion;
    const camera = scene.camera;
    const center = sphere?.center;
    // Where the camera is in the chart's coordinates, for which side of the globe faces it
    const eye = camera && center ? camera.position.clone().sub(scene.root.position) : null;

    const shown: { candidate: (typeof placed)[number]; rect: ReturnType<typeof getTextRect> }[] =
      [];
    for (const candidate of placed) {
      const { x, y, z } = candidate;
      if (scene.clipped(x, y)) continue;
      if (eye && center) {
        point.set(x, z, y);
        toCamera.copy(eye).sub(point);
        if (toCamera.dot(point.set(x - center[0], z - center[1], y - center[2])) <= 0) continue;
      }
      const at = scene.project(x, y, z);
      if (!at) continue;
      const size = sizeOf(candidate.text);
      const rect = { ...size, x: at.x + size.x, y: at.y + size.y };
      // Wholly on screen (not cut off at its edge)
      if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height)
        continue;
      shown.push({ candidate, rect });
    }

    let kept = shown;
    if (occludeProp) {
      const { padding = 2 } = occludeProp === true ? {} : occludeProp;
      const rank =
        priority == null
          ? defaultPriority
          : typeof priority === 'function'
            ? priority
            : (f: VectorTileFeature) => Number(f.properties[priority]) || 0;
      const order = new Map(shown.map((item, i) => [item, i]));
      kept = occlude(shown, (item) => item.rect, {
        priority: (item) => rank(item.candidate.feature),
        padding,
      }).sort((a, b) => order.get(a)! - order.get(b)!);
    }

    const cScale = ctx.cScale;
    return kept.map(({ candidate }): SceneLabel => {
      const { feature } = candidate;
      return {
        key: candidate.key,
        x: candidate.x,
        y: candidate.y,
        z: candidate.z,
        text: candidate.text,
        class: className,
        textAnchor: 'middle',
        verticalAnchor: 'middle',
        fontSize: props.fontSize,
        // Else the color its class gives it
        color: fill == null ? undefined : resolveColorProp(fill, feature, cScale),
        stroke:
          (stroke == null ? undefined : resolveColorProp(stroke, feature, cScale)) ??
          'var(--color-surface-100, light-dark(white, black))',
        strokeWidth,
        opacity: props.opacity,
      };
    });
  });

  $effect(() => scene.addLabels(labels));
</script>

<style>
  @layer components {
    /* As the core `GeoTileLabels` draws them: small text, a halo of the background around it */
    :global(:where(.lc-geo-tile-labels-text)) {
      font-size: 12px;
    }
    :global(:where(.lc-webgl-label.lc-geo-tile-labels-text)) {
      font-weight: 400;
      color: color-mix(in oklab, var(--color-surface-content, currentColor) 80%, transparent);
    }
  }
</style>
