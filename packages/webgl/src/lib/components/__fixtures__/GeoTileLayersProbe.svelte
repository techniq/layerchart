<script lang="ts">
  import { getGeoTileLayers, type GeoTileLayers } from '../GeoTile/GeoTileLayers.js';

  let { onLayers }: { onLayers: (layers: GeoTileLayers) => void } = $props();

  // svelte-ignore state_referenced_locally
  onLayers(getGeoTileLayers()!);
</script>
