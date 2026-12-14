<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { ChartState } from 'layerchart';
  import { Chart, GeoTile, GeoTileLayer, WebGL } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import Probe from './Probe.svelte';

  /** A vector `GeoTile` with a layer drawn onto its tiles, and one standing its areas up */
  let {
    chart,
    geotile,
    z,
    onScene,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    z: ComponentProps<typeof GeoTileLayer>['z'];
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile}>
        <GeoTileLayer layer="water" fill="rgb(0, 0, 255)" />
        <GeoTileLayer layer="building" {z} fill="gray" />
      </GeoTile>
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
