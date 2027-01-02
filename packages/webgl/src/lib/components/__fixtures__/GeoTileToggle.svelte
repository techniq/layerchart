<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Chart, GeoTile, GeoTileLayer, WebGL } from '../../index.js';
  import type { GeoTileLayers } from '../GeoTile/GeoTileLayers.js';
  import GeoTileLayersProbe from './GeoTileLayersProbe.svelte';

  /** A vector `GeoTile` with three layers, the one in the middle turned off and on by `shown` */
  let {
    chart,
    geotile,
    shown,
    onLayers,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    shown: boolean;
    onLayers: (layers: GeoTileLayers) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile}>
        <GeoTileLayer layer="water" />
        {#if shown}
          <GeoTileLayer layer="roads" />
        {/if}
        <GeoTileLayer layer="rail" />
        <GeoTileLayersProbe {onLayers} />
      </GeoTile>
    </WebGL>
  </Chart>
</div>
