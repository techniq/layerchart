<script lang="ts">
  /**
   * Its `GeoTileLabels` taking names only from tiles within a style layer's zooms (its
   * `minzoom` / `maxzoom`, read against each tile's zoom) (in a 3D view, those in the distance
   * coarser, with fewer names)
   */
  import type { Snippet } from 'svelte';
  import { getGeoTileLayers, setGeoTileLayers, type GeoTileLayers } from './GeoTileLayers.js';

  let { minzoom, maxzoom, children }: { minzoom?: number; maxzoom?: number; children: Snippet } =
    $props();

  const layers = getGeoTileLayers()!;
  const labelData = $derived(
    layers.labelData.filter(({ tile, zoom = tile[2] }) => {
      if (minzoom != null && zoom < Math.floor(minzoom)) return false;
      return maxzoom == null || zoom < maxzoom;
    })
  );
  // The rest as its `GeoTile`'s
  setGeoTileLayers(Object.create(layers, { labelData: { get: () => labelData } }) as GeoTileLayers);
</script>

{@render children()}
