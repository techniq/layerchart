<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Chart, GeoTile, WebGL } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import type { GeoTileLayers } from '../GeoTile/GeoTileLayers.js';
  import Probe from './Probe.svelte';
  import GeoTileLayersProbe from './GeoTileLayersProbe.svelte';

  /** A `GeoTile` drawn with a map `style` */
  let {
    chart,
    geotile,
    onScene,
    onLayers,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    onScene: (scene: SceneState) => void;
    onLayers: (layers: GeoTileLayers) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile}>
        <GeoTileLayersProbe {onLayers} />
      </GeoTile>
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
