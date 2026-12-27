<script lang="ts">
  import { geoMercator } from 'd3-geo';
  import type { ChartState } from '$lib/states/chart.svelte.js';
  import Chart from '../../Chart/Chart.svelte';
  import GeoTile from '../../geo/GeoTile/GeoTile.svelte';
  import type { GeoTilePropsWithoutHTML } from '../../geo/GeoTile/GeoTile.shared.svelte.js';
  import Layer from '../../layers/Layer.svelte';
  import Attribution, { type AttributionProps } from '../Attribution.svelte';

  /** A map of `tiles`, each a `GeoTile`, with its `Attribution` */
  let {
    tiles = [],
    attribution = {},
    open = $bindable(),
    layer = 'svg',
    zoomable = true,
    oncontext,
  }: {
    tiles?: GeoTilePropsWithoutHTML[];
    attribution?: AttributionProps;
    open?: boolean;
    layer?: 'svg' | 'canvas';
    zoomable?: boolean;
    oncontext?: (context: ChartState<any>) => void;
  } = $props();
</script>

<Chart
  width={400}
  height={300}
  geo={{ projection: geoMercator, domain: { center: [0, 0], radius: 10 } }}
  transform={zoomable ? { mode: 'projection', scrollMode: 'scale' } : undefined}
>
  {#snippet children({ context })}
    {oncontext?.(context)}
    <!-- (Before the tiles it credits) -->
    <Attribution {...attribution} bind:open />
    <Layer type={layer}>
      {#each tiles as props, i (i)}
        <GeoTile {...props} />
      {/each}
    </Layer>
  {/snippet}
</Chart>
