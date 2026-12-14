<script lang="ts" module>
  export type { GeoTileLabelsProps } from 'layerchart/geo';
</script>

<script lang="ts">
  import { GeoTileLabels as GeoTileLabelsCore, type GeoTileLabelsProps } from 'layerchart/geo';
  import GeoTileLabelsWebGL from './GeoTileLabels.webgl.svelte';
  import { hasSceneContext } from '../../contexts/scene.svelte.js';

  let props: GeoTileLabelsProps = $props();

  // The WebGL mark inside a `<WebGL>` scene, LayerChart's in an `Svg`, `Canvas`, or `Html` layer
  const inScene = hasSceneContext();
</script>

{#if inScene}
  <GeoTileLabelsWebGL {...props} />
{:else}
  <GeoTileLabelsCore {...props} />
{/if}
