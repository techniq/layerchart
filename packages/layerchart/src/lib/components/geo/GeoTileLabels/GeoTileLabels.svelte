<script lang="ts" module>
  export type {
    GeoTileLabel,
    GeoTileLabelsProps,
    GeoTileLabelsPropsWithoutHTML,
  } from './GeoTileLabels.shared.svelte.js';
</script>

<!--
  @component
  Labels a `GeoTile`'s vector tile points (ex. places, peaks) and lines (ex. streets), on screen
  above the tiles: their `name` (or `value`), those overlapping a higher `priority` one left out.
-->
<script lang="ts">
  import Image from '../../Image/Image.svelte';
  import { loadingImages } from '../../Image/Image.shared.svelte.js';
  import Text from '../../Text/Text.svelte';
  import { getChartContext } from '$lib/contexts/chart.js';
  import { resolveColorProp } from '$lib/utils/dataProp.js';
  import { LabelCollisions } from '$lib/utils/labelCollisions.svelte.js';
  import { siblingPosition } from '$lib/utils/siblingOrder.svelte.js';
  import { linePath } from '$lib/utils/lineLabel.js';
  import { getGeoTileContext } from '../GeoTile/GeoTileContext.js';
  import { GeoTileLabelsState, type GeoTileLabelsProps } from './GeoTileLabels.shared.svelte.js';

  let props: GeoTileLabelsProps = $props();

  const ctx = getChartContext();
  const geoTile = getGeoTileContext();
  if (!geoTile) {
    console.warn('GeoTileLabels: draw it in a `GeoTile` with a vector `format` (ex. `"mvt"`)');
  }
  /** Its `GeoTile`'s, with its other `GeoTileLabels`' */
  const collisions = geoTile?.collisions ?? new LabelCollisions();

  const s = new GeoTileLabelsState(() => props, {
    collisions: () => collisions,
    container: () => {
      // (Read again for a responsive class)
      void ctx.containerWidth;
      return ctx.containerRef;
    },
    tiles() {
      if (!geoTile) return [];
      const { zoom, world, draws, warp } = geoTile;
      const tileSize = Math.round(world.size / 2 ** zoom);
      // (Bent tiles are each about that size, but for one standing in for those within it)
      if (warp) return draws.map((draw) => ({ ...draw, pixels: tileSize / draw.view[2] }));
      return draws.map(({ tile, data, view }) => ({
        tile,
        data,
        view,
        pixels: tileSize * 2 ** Math.max(0, Math.floor(zoom) - tile[2]),
      }));
    },
    view() {
      const { x, y, size } = geoTile?.world ?? { x: 0, y: 0, size: 1 };
      const turn = geoTile?.turn ?? 0;
      const warp = geoTile?.warp;
      return {
        width: ctx.width,
        height: ctx.height,
        world: size,
        project(spots, i) {
          if (warp) {
            const at = warp.place(spots[2 * i], spots[2 * i + 1]);
            return at && { x: at[0], y: at[1] };
          }
          // (Past the map's edge, where a tile it cuts through isn't drawn)
          if (turn && (spots[2 * i] < turn || spots[2 * i] >= 1 + turn)) return null;
          return { x: x + spots[2 * i] * size, y: y + spots[2 * i + 1] * size };
        },
      };
    },
  });
  // Placed among them now (in the order declared), until it's gone
  const remove = s.addTo(collisions, geoTile && siblingPosition(geoTile.order));
  $effect(() => remove);

  const labels = $derived(
    s.labels.map((label) => ({
      ...label,
      path: label.along && linePath(label.along),
      fill: resolveColorProp(props.fill, label.feature, ctx.cScale),
      stroke: resolveColorProp(props.stroke, label.feature, ctx.cScale),
    }))
  );

  // Its `GeoTile` waits for its icons to load (on `Canvas`, which draws them once they have)
  $effect(() => {
    const waiting = () => labels.some(({ icon }) => icon && loadingImages.has(icon.href));
    geoTile?.waits.add(waiting);
    return () => geoTile?.waits.delete(waiting);
  });
</script>

{#each labels as label (label.key)}
  {@const { icon, parts, path } = label}
  {@const iconOpacity = (icon?.opacity ?? props.opacity ?? 1) * parts.icon}
  {#if icon && iconOpacity > 0}
    <Image
      href={icon.href}
      x={label.x + (icon.dx ?? 0)}
      y={label.y + (icon.dy ?? 0)}
      width={icon.width}
      height={icon.height}
      opacity={iconOpacity}
    />
  {/if}
  {#if label.value}
    {#each parts.texts as text (text.key)}
      <Text
        x={path ? undefined : label.x + text.x}
        y={path ? undefined : label.y + text.y}
        value={label.value}
        {path}
        startOffset={path ? '50%' : undefined}
        truncate={false}
        lineHeight="{s.lineHeight}px"
        dominantBaseline={path ? 'middle' : undefined}
        textAnchor={text.anchor}
        verticalAnchor="middle"
        fill={label.fill}
        stroke={label.stroke}
        strokeWidth={props.strokeWidth}
        fontSize={props.fontSize}
        opacity={(props.opacity ?? 1) * text.opacity}
        class={s.className}
        style={props.style}
      />
    {/each}
  {/if}
{/each}

<style>
  @layer components {
    /* Small text with a halo of the background around it, to read over roads and water */
    /* (Beneath a given `fontSize` / `strokeWidth`: an Svg attribute yields to any CSS) */
    :global(:where(.lc-geo-tile-labels-text):not([font-size])) {
      font-size: 12px;
    }
    :global(:where(.lc-geo-tile-labels-text):not([stroke-width])) {
      stroke-width: 3px;
    }
    :global(:where(.lc-geo-tile-labels-text)) {
      stroke-linejoin: round;
      --fill-color: color-mix(
        in oklab,
        var(--color-surface-content, currentColor) 80%,
        transparent
      );
      --stroke-color: var(--color-surface-100, light-dark(white, black));
    }
  }
</style>
