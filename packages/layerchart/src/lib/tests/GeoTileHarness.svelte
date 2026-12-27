<script lang="ts">
  /** A `GeoTile` over a small area, in a layer of the given type */
  import { geoMercator, type GeoProjection } from 'd3-geo';
  import Chart from '$lib/components/Chart/Chart.svelte';
  import Layer from '$lib/components/layers/Layer.svelte';
  import GeoTile from '$lib/components/geo/GeoTile/GeoTile.svelte';
  import GeoTileLabels from '$lib/components/geo/GeoTileLabels/GeoTileLabels.svelte';
  import GeoTileLayer from '$lib/components/geo/GeoTileLayer/GeoTileLayer.svelte';
  import type { GeoTileLayerProps } from '$lib/components/geo/GeoTileLayer/GeoTileLayer.shared.svelte.js';
  import type { GeoTileLabelsProps } from '$lib/components/geo/GeoTileLabels/GeoTileLabels.svelte';
  import type { VectorTileDecode } from '$lib/utils/vectorTile.js';
  import type { MapStyle } from '$lib/utils/mapStyle.js';
  import type { TileLoad } from '$lib/utils/tile.svelte.js';

  let {
    url,
    zoomDelta = 0,
    layer = 'svg',
    padding = 0,
    format,
    background,
    style,
    load,
    labels,
    layers,
    projection = geoMercator,
    area = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-10, -10],
          [-10, 10],
          [10, 10],
          [10, -10],
          [-10, -10],
        ],
      ],
    },
  }: {
    url?: (x: number, y: number, z: number) => string;
    zoomDelta?: number;
    layer?: 'svg' | 'canvas';
    padding?: number;
    format?: 'image' | 'mvt' | VectorTileDecode;
    background?: string;
    style?: MapStyle;
    load?: TileLoad;
    /** Draws the tiles' labels with these props (and nothing else), or a `GeoTileLabels` each */
    labels?: GeoTileLabelsProps | GeoTileLabelsProps[];
    /** Draws the tiles with a `GeoTileLayer` each */
    layers?: GeoTileLayerProps[];
    projection?: () => GeoProjection;
    /** What the chart fits (else 10° about the middle of the world) */
    area?: GeoJSON.Geometry;
  } = $props();
</script>

<Chart geo={{ projection, fitGeojson: area }} width={400} height={300} {padding}>
  <Layer type={layer}>
    <!-- (`debug` outlines each tile, for the test to count them) -->
    {#if layers}
      <GeoTile {url} {zoomDelta} {format}>
        {#each layers as props, i (i)}
          <GeoTileLayer {...props} />
        {/each}
      </GeoTile>
    {:else if labels}
      <GeoTile {url} {zoomDelta} {format} {background}>
        {#each Array.isArray(labels) ? labels : [labels] as props, i (i)}
          <GeoTileLabels {...props} />
        {/each}
      </GeoTile>
    {:else}
      <GeoTile {url} {load} {zoomDelta} {format} {background} {style} debug={layer === 'svg'} />
    {/if}
  </Layer>
</Chart>
