<script lang="ts" module>
  import type { GeoTileProps } from './GeoTile.shared.svelte.js';
</script>

<script lang="ts">
  import { getChartContext } from 'layerchart';
  import { getSphere } from '../../utils/globe.js';
  import { placesTilesWhole } from '../../utils/tiles.js';
  import Group from '../Group/Group.webgl.svelte';
  import GeoTileTiles from './GeoTile.tiles.svelte';

  let { group, ...props }: GeoTileProps = $props();

  const ctx = getChartContext();

  /** On a flat map of another projection than Web Mercator's, the tiles are bent to it */
  const bent = $derived(
    !!ctx.geo.projection &&
      !props.elevation &&
      !getSphere(ctx) &&
      !placesTilesWhole(ctx.geo.projection)
  );
</script>

{#snippet tiles()}
  {#if bent}
    <!-- Only charts bending them load what does -->
    {#await import('./GeoTile.bent.svelte') then { default: GeoTileBent }}
      <GeoTileBent {...props} />
    {/await}
  {:else}
    <GeoTileTiles {...props} />
  {/if}
{/snippet}

<!-- In a `Group` of its `group` props, as the core `GeoTile` draws its tiles in one -->
{#if group}
  <Group {...group}>
    {@render tiles()}
  </Group>
{:else}
  {@render tiles()}
{/if}
