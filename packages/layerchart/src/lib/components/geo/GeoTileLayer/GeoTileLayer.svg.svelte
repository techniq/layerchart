<script lang="ts" module>
  export type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import { GeoTileLayerState, type GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';

  let props: GeoTileLayerProps = $props();

  const s = new GeoTileLayerState(() => props);
  const id = $props.id();

  type Drawn = {
    d: string;
    /** An area (and its outline), a line, or only an area's outline */
    kind: 'fill' | 'line' | 'outline';
    fill?: string;
    stroke?: string;
  };
  const warped = $derived(
    s.warped?.flatMap(({ kind, fill, stroke, draw }): Drawn[] => {
      if (kind === 'line') return [{ d: draw('lines'), kind, stroke }];
      const area: Drawn = { d: draw('areas'), kind, fill, stroke: 'none' };
      // Its outline apart from it (if it could have one), as it isn't drawn where tiles cut it
      const outlined = (stroke ?? s.stroke ?? (props.class ? '' : 'none')) !== 'none';
      return outlined ? [area, { d: draw('lines'), kind: 'outline', stroke }] : [area];
    })
  );
</script>

<g
  class="lc-geo-tile-layer"
  onpointermove={s.pointed ? s.onpointermove : undefined}
  onpointerleave={s.pointed ? s.onpointerleave : undefined}
  onclick={s.pointed ? s.onclick : undefined}
>
  {#each s.items as item, i (item.key)}
    {@const e = item.extent}
    {@const [u, v, size] = item.view}
    <!-- (Less of it across where the map's edge cuts through it) -->
    {@const from = u + ((item.shown.x - item.box.x) / item.box.width) * size}
    {@const across = (item.shown.width / item.box.width) * size}
    <!-- The tile's own units, clipped to its square (an `<svg>` clips by default) -->
    <svg
      x={item.shown.x}
      y={item.box.y}
      width={item.shown.width}
      height={item.box.height}
      viewBox="{from * e} {v * e} {across * e} {size * e}"
      preserveAspectRatio="none"
      style:overflow="hidden"
    >
      {@render drawn(
        item.paths.map(({ kind, fill, stroke, d }) => ({ d, kind, fill, stroke })),
        i,
        { x: u * e, y: v * e, width: size * e, height: size * e }
      )}
    </svg>
  {/each}
  {#if warped}
    <!-- (Bent: every tile's, in the chart's pixels) -->
    {@render drawn(warped, 0, { x: 0, y: 0, width: s.chartCtx.width, height: s.chartCtx.height })}
  {/if}
</g>

{#snippet drawn(
  paths: Drawn[],
  i: number,
  area: { x: number; y: number; width: number; height: number }
)}
  {#if props.strokeGapWidth}
    <!-- Each line's gap cut out of them all, what's beneath showing through -->
    <mask id="{id}-gap-{i}" maskUnits="userSpaceOnUse" {...area}>
      <rect {...area} fill="white" />
      {#each paths as path}
        <path
          d={path.d}
          fill="none"
          stroke="black"
          stroke-width={props.strokeGapWidth}
          stroke-linecap={props.strokeLinecap ?? 'round'}
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
        />
      {/each}
    </mask>
  {/if}
  <g mask={props.strokeGapWidth ? `url(#${id}-gap-${i})` : undefined}>
    {#each paths as path}
      <path
        d={path.d}
        fill={path.kind === 'fill' ? (path.fill ?? s.fill) : 'none'}
        stroke={path.stroke ?? s.stroke}
        stroke-width={props.strokeGapWidth
          ? props.strokeGapWidth + 2 * (props.strokeWidth ?? 1)
          : props.strokeWidth}
        stroke-dasharray={props.strokeDasharray}
        stroke-linecap={props.strokeLinecap ?? 'round'}
        stroke-linejoin="round"
        fill-opacity={props.fillOpacity}
        stroke-opacity={props.strokeOpacity}
        opacity={props.opacity}
        vector-effect="non-scaling-stroke"
        class={clsx(
          path.kind === 'line' ? 'lc-geo-tile-layer-line' : 'lc-geo-tile-layer-fill',
          props.class
        )}
      />
    {/each}
  </g>
{/snippet}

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
