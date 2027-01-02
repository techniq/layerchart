<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Chart, GeoPath, GeoTile, Spline, WebGL } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import Probe from './Probe.svelte';

  /**
   * A `GeoTile` (with terrain, or not) and a line over it (a `Spline`, or a `GeoPath`), with
   * heights of its own or none
   */
  let {
    chart,
    geotile,
    line,
    mark = 'spline',
    onScene,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    line: { data: { long: number; lat: number; elev: number }[]; z?: string };
    mark?: 'spline' | 'geopath';
    onScene: (scene: SceneState) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile} />
      {#if mark === 'geopath'}
        <GeoPath
          geojson={{
            type: 'LineString',
            coordinates: line.data.map((d) => [d.long, d.lat]),
          }}
          stroke="red"
          strokeWidth={4}
        />
      {:else}
        <Spline data={line.data} x="long" y="lat" z={line.z} stroke="red" strokeWidth={4} />
      {/if}
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
