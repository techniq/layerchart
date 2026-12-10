<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { ChartState } from 'layerchart';
  import { Chart, GeoTile, WebGL } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import type { GeoTileLayers } from '../GeoTile/GeoTileLayers.js';
  import Probe from './Probe.svelte';
  import LayersProbe from './GeoTileLayersProbe.svelte';

  /** A vector `GeoTile`, handing over what it tells its children (its ground, and what hides) */
  let {
    chart,
    geotile,
    onScene,
    onLayers,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
    onLayers: (layers: GeoTileLayers) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile}>
        <LayersProbe {onLayers} />
      </GeoTile>
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
