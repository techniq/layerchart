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
  import { getChartContext, resolveColorProp } from 'layerchart';
  import { GeoTileLabelsState } from 'layerchart/base';
  import { LabelCollisions } from 'layerchart/utils/labelCollisions.svelte';
  import { siblingPosition } from 'layerchart/utils/siblingOrder.svelte';
  import { linePath } from 'layerchart/utils/lineLabel';
  import { labelLineHeight } from 'layerchart/utils/tileLabels';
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

  /** Where labels are kept from overlapping: its `GeoTile`'s, with its other `GeoTileLabels`' */
  const collisions = $derived(
    layers?.collisions(() => new LabelCollisions({ zoom: () => layers.zoom }))
  );

  const point = new Vector3();
  const toCamera = new Vector3();

  const s = new GeoTileLabelsState(() => props, {
    collisions: () => collisions,
    container() {
      // (Read again for a responsive class, or the theme's)
      void ctx.containerWidth;
      void scene.themeVersion;
      return ctx.containerRef;
    },
    tiles() {
      if (!layers) return [];
      const { tileSize, labelData } = layers;
      return labelData.map(({ tile, data, zoom = tile[2] }) => ({
        tile,
        data,
        pixels: tileSize * 2 ** Math.max(0, zoom - tile[2]),
      }));
    },
    /** Just above the ground (or the globe) in the chart, as `x`, `y`, `z` triples */
    place() {
      const place = placer(ctx, sphere);
      const ground = layers?.ground ?? (() => 0);
      return (spots) => {
        const points: number[] = [];
        for (let i = 0; i < spots.length; i += 2) {
          const [longitude, latitude] = [tileLongitude(spots[i], 0), tileLatitude(spots[i + 1], 0)];
          const [x, z, y] = place(longitude, latitude, ground(longitude, latitude) + 1);
          points.push(x, y, z);
        }
        return points;
      };
    },
    view() {
      void scene.cameraVersion;
      const camera = scene.camera;
      const center = sphere?.center;
      // Where the camera is in the chart's coordinates, for which side of the globe faces it
      const eye = camera && center ? camera.position.clone().sub(scene.root.position) : null;
      const { clipped, project } = scene.projector();
      return {
        width: scene.width,
        height: scene.height,
        world: 512 * 2 ** (layers?.zoom ?? 0),
        project(points, i) {
          const [x, y, z] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]];
          if (clipped(x, y)) return null;
          if (eye && center) {
            point.set(x, z, y);
            toCamera.copy(eye).sub(point);
            // Behind the globe
            if (toCamera.dot(point.set(x - center[0], z - center[1], y - center[2])) <= 0)
              return null;
          }
          return project(x, y, z);
        },
        // Smaller farther off, and larger nearer, through a tilted camera; and none near the
        // horizon, over 5 times as far as what the camera looks at
        scale(points) {
          const scale = scene.perspectiveRatio(points[0], points[1], points[2]);
          return scale < 0.6 ? 0 : scale;
        },
        hidden:
          layers &&
          ((points, i) => layers.hidden(points[3 * i], points[3 * i + 1], points[3 * i + 2])),
      };
    },
  });
  // Placed among them (in the order declared), until it's gone
  const order = layers && siblingPosition(layers.order);
  $effect(() => collisions && s.addTo(collisions, order));

  /** Its lines aligned on the side of it at its point */
  const textAlign = { start: 'left', middle: 'center', end: 'right' };

  /** Those placed, drawn over the scene */
  const labels = $derived.by((): SceneLabel[] => {
    const { fill, stroke, strokeWidth = 3, fontSize, opacity = 1, style } = props;
    const cScale = ctx.cScale;
    // A class's own fill and stroke win over the props, as CSS does in core's layers
    const look = scene.style(props.class);
    const classFill = look?.fillSet && look.fill !== 'currentColor' ? look.fill : null;
    const classStroke = look?.strokeSet ? look.stroke : null;
    const icons: SceneLabel[] = [];
    const texts: SceneLabel[] = [];
    const lines: SceneLabel[] = [];
    for (const { key, value, x, y, icon, scale, along, point: at, feature, parts } of s.labels) {
      // At its point in the chart, or (along a line) on screen
      const where = at
        ? { x: at[0], y: at[1], z: at[2], scale }
        : { x: 0, y: 0, z: 0, screen: { x, y } };
      const iconOpacity = (icon?.opacity ?? opacity) * parts.icon;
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
      if (!value) continue;
      for (const text of parts.texts) {
        const label: SceneLabel = {
          ...where,
          key: `${key}${text.key}`,
          text: value,
          class: s.className,
          style,
          textAnchor: text.anchor,
          verticalAnchor: 'middle',
          fontSize,
          // Else the text color its class gives it
          color: classFill ?? (fill == null ? undefined : resolveColorProp(fill, feature, cScale)),
          stroke:
            classStroke ??
            (stroke == null ? undefined : resolveColorProp(stroke, feature, cScale)) ??
            'var(--color-surface-100, light-dark(white, black))',
          strokeWidth: look?.strokeNone ? 0 : strokeWidth,
          opacity: opacity * text.opacity,
        };
        if (along) {
          // From its spot, so the path's the same as the map pans
          lines.push({ ...label, path: linePath(along.map((n, i) => n - (i % 2 ? y : x))) });
        } else {
          texts.push({
            ...label,
            style: `text-align: ${textAlign[text.anchor]}; line-height: ${labelLineHeight}; ${style ?? ''}`,
            dx: text.x,
            dy: text.y,
          });
        }
      }
    }
    return [...icons, ...texts, ...lines];
  });

  $effect(() => scene.addLabels(() => labels));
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
