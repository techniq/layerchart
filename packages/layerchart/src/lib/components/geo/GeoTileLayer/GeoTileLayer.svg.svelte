<script lang="ts" module>
  export type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import { GeoTileLayerState, type GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';

  let props: GeoTileLayerProps = $props();

  const s = new GeoTileLayerState(() => props);
</script>

<g
  class="lc-geo-tile-layer"
  onpointermove={s.pointed ? s.onpointermove : undefined}
  onpointerleave={s.pointed ? s.onpointerleave : undefined}
  onclick={s.pointed ? s.onclick : undefined}
>
  {#each s.items as item (item.key)}
    {@const e = item.extent}
    {@const [u, v, size] = item.view}
    <!-- The tile's own units, clipped to its square (an `<svg>` clips by default) -->
    <svg
      x={item.box.x}
      y={item.box.y}
      width={item.box.width}
      height={item.box.height}
      viewBox="{u * e} {v * e} {size * e} {size * e}"
      preserveAspectRatio="none"
      style:overflow="hidden"
    >
      {#each item.paths as path}
        <path
          d={path.d}
          fill={path.kind === 'line' ? 'none' : (path.fill ?? s.fill)}
          stroke={path.stroke ?? s.stroke}
          stroke-width={props.strokeWidth}
          stroke-dasharray={props.strokeDasharray}
          fill-opacity={props.fillOpacity}
          stroke-opacity={props.strokeOpacity}
          opacity={props.opacity}
          vector-effect="non-scaling-stroke"
          class={clsx(
            path.kind === 'fill' ? 'lc-geo-tile-layer-fill' : 'lc-geo-tile-layer-line',
            props.class
          )}
        />
      {/each}
    </svg>
  {/each}
</g>

<style>
  @layer base {
    /* Areas lightly filled (overlapping ones show through each other), lines in a mid gray */
    :global(
      :where(.lc-layout-svg .lc-geo-tile-layer-fill, svg.lc-geo-tile-layer-fill):not([fill])
    ) {
      fill: var(
        --fill-color,
        color-mix(in oklab, var(--color-surface-content, currentColor) 8%, transparent)
      );
    }
    :global(
      :where(.lc-layout-svg .lc-geo-tile-layer-fill, svg.lc-geo-tile-layer-fill):not([stroke])
    ) {
      stroke: var(--stroke-color, none);
    }
    :global(
      :where(.lc-layout-svg .lc-geo-tile-layer-line, svg.lc-geo-tile-layer-line):not([stroke])
    ) {
      stroke: var(
        --stroke-color,
        color-mix(in oklab, var(--color-surface-content, currentColor) 35%, transparent)
      );
    }
  }
</style>
