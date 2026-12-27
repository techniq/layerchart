<script lang="ts" module>
  export type { GeoPointProps, GeoPointPropsWithoutHTML } from './GeoPoint.shared.svelte.js';
</script>

<!--
  @component
  @deprecated Use `Circle` for points, ex. `<Circle data={cities} cx="longitude" cy="latitude" r={4} />`,
  or `Group` for markers of your own, ex. `<Group data={cities} x="longitude" y="latitude">`.
-->
<script lang="ts">
  import { getLayerContext } from '$lib/contexts/layer.js';
  import GeoPointSvg from './GeoPoint.svg.svelte';
  import GeoPointCanvas from './GeoPoint.canvas.svelte';
  import GeoPointHtml from './GeoPoint.html.svelte';
  import type { GeoPointProps } from './GeoPoint.shared.svelte.js';

  const layerCtx = getLayerContext();

  let props: GeoPointProps = $props();
</script>

{#if layerCtx === 'svg'}
  <GeoPointSvg {...props} />
{:else if layerCtx === 'canvas'}
  <GeoPointCanvas {...props} />
{:else if layerCtx === 'html'}
  <GeoPointHtml {...props} />
{/if}
