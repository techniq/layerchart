<!--
  @component
  Finds the data for `TooltipContext`'s `voronoi` mode, with a cell per point
-->
<script lang="ts">
  import { clsx } from 'clsx';

  import type { TooltipShow } from '$lib/states/tooltip.svelte.js';
  import Svg from '../layers/Svg.svelte';
  import Voronoi from '../Voronoi/Voronoi.svg.svelte';
  import type { TooltipContextProps } from './TooltipContext.svelte';

  let {
    x,
    y,
    radius,
    debug,
    onclick,
    show,
    hide,
  }: Pick<TooltipContextProps, 'x' | 'y' | 'radius' | 'debug'> &
    Required<Pick<TooltipContextProps, 'onclick'>> & { show: TooltipShow; hide: () => void } =
    $props();
</script>

<Svg>
  <!-- `Voronoi` resolves its own panel's rows, so there's nothing to narrow here -->
  <Voronoi
    {x}
    {y}
    r={radius}
    onpointerenter={(e, { data }) => {
      show(e, data);
    }}
    onpointermove={(e, { data }) => {
      show(e, data);
    }}
    onpointerleave={() => hide()}
    onpointerdown={(e) => {
      // @ts-expect-error
      if (e.target?.hasPointerCapture(e.pointerId)) {
        // @ts-expect-error
        e.target.releasePointerCapture(e.pointerId);
      }
    }}
    onclick={(e, { data }) => {
      onclick(e, { data });
    }}
    classes={{ path: clsx('lc-tooltip-voronoi-path', debug && 'debug') }}
  />
</Svg>

<style>
  @layer components {
    :global(:where(.lc-tooltip-voronoi-path)) {
      &.debug {
        stroke: var(--color-danger);
        fill: color-mix(in oklab, var(--color-danger) 10%, transparent);
      }
    }
  }
</style>
