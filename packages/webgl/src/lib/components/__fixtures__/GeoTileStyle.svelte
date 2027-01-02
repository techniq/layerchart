<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { ChartState } from 'layerchart';
  import { Camera, Chart, GeoTile, GeoTileLayer, WebGL, type CameraProps } from '../../index.js';
  import type { GeoTileLayerProps } from '../GeoTileLayer/GeoTileLayer.shared.svelte.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import type { GeoTileLayers } from '../GeoTile/GeoTileLayers.js';
  import Probe from './Probe.svelte';
  import GeoTileLayersProbe from './GeoTileLayersProbe.svelte';

  /** A vector `GeoTile`, drawn with a map `style` or `GeoTileLayer`s */
  let {
    chart,
    geotile,
    onScene,
    onLayers,
    layers = [],
    camera,
  }: {
    chart: Record<string, unknown>;
    geotile: ComponentProps<typeof GeoTile>;
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
    onLayers: (layers: GeoTileLayers) => void;
    layers?: GeoTileLayerProps[];
    camera?: CameraProps;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart {...chart as any}>
    <WebGL>
      <GeoTile {...geotile}>
        <GeoTileLayersProbe {onLayers} />
        {#each layers as props, i (i)}
          <GeoTileLayer {...props} />
        {/each}
      </GeoTile>
      {#if camera}
        <Camera {...camera} />
      {/if}
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
