<script lang="ts">
  /** A `GeoPoint` at the middle of a 400 × 300 map, in a layer of the given type */
  import { geoMercator } from 'd3-geo';
  import Chart from '$lib/components/Chart/Chart.svelte';
  import Layer from '$lib/components/layers/Layer.svelte';
  import GeoPoint from '$lib/components/geo/GeoPoint/GeoPoint.svelte';

  let {
    layer,
    marker = false,
    class: className,
  }: {
    layer: 'svg' | 'html';
    /** Whether it has its own markup, rather than a circle */
    marker?: boolean;
    class?: string;
  } = $props();

  const geojson = {
    type: 'MultiPoint' as const,
    coordinates: [
      [-10, -10],
      [10, 10],
    ],
  };
</script>

{#snippet button()}
  <button>Here</button>
{/snippet}

<Chart geo={{ projection: geoMercator, fitGeojson: geojson }} width={400} height={300}>
  <Layer type={layer}>
    <GeoPoint lat={0} long={0} r={5} class={className} children={marker ? button : undefined} />
  </Layer>
</Chart>
