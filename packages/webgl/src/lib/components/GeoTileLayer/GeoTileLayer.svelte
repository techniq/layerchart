<script lang="ts" module>
  export type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import { GeoTileLayer as GeoTileLayerCore } from 'layerchart/geo';
  import GeoTileLayerWebGL from './GeoTileLayer.webgl.svelte';
  import { hasSceneContext } from '../../contexts/scene.svelte.js';
  import type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';

  let props: GeoTileLayerProps = $props();

  // The WebGL mark inside a `<WebGL>` scene, LayerChart's in an `Svg`, `Canvas`, or `Html` layer
  const inScene = hasSceneContext();
</script>

{#if inScene}
  <GeoTileLayerWebGL {...props} />
{:else}
  <GeoTileLayerCore {...props} />
{/if}
