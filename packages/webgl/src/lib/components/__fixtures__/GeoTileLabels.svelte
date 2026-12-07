<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { ChartState } from 'layerchart';
  import { Chart, GeoTile, GeoTileLabels, WebGL } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import Probe from './Probe.svelte';

  /** A vector `GeoTile` labeling its tiles' points */
  let {
    chart,
    geotile,
    labels = {},
    onScene,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    /** A `GeoTileLabels`' props, or several's */
    labels?: ComponentProps<typeof GeoTileLabels> | ComponentProps<typeof GeoTileLabels>[];
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile}>
        {#each Array.isArray(labels) ? labels : [labels] as props, i (i)}
          <GeoTileLabels {...props} />
        {/each}
      </GeoTile>
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
