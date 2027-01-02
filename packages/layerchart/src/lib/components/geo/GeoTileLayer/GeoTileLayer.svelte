<script lang="ts" module>
  export type {
    GeoTileLayerProps,
    GeoTileLayerPropsWithoutHTML,
    VectorTileFeature,
  } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import { getLayerContext } from '$lib/contexts/layer.js';
  import GeoTileLayerSvg from './GeoTileLayer.svg.svelte';
  import GeoTileLayerCanvas from './GeoTileLayer.canvas.svelte';
  import type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';

  const layerCtx = getLayerContext();

  let props: GeoTileLayerProps = $props();
</script>

{#if layerCtx === 'svg'}
  <GeoTileLayerSvg {...props} />
{:else if layerCtx === 'canvas'}
  <GeoTileLayerCanvas {...props} />
{/if}
