<script lang="ts" module>
  export type {
    GeoTileLabel,
    GeoTileLabelsProps,
    GeoTileLabelsPropsWithoutHTML,
  } from './GeoTileLabels.shared.svelte.js';
</script>

<!--
  @component
  Labels a `GeoTile`'s vector tile points (ex. places, peaks), on screen above the tiles: their
  `name` (or `value`), those overlapping a higher `priority` one left out.
-->
<script lang="ts">
  import Text from '../../Text/Text.svelte';
  import { GeoTileLabelsState, type GeoTileLabelsProps } from './GeoTileLabels.shared.svelte.js';

  let props: GeoTileLabelsProps = $props();

  const s = new GeoTileLabelsState(() => props);
</script>

{#each s.labels as label (label.key)}
  <Text
    x={label.x}
    y={label.y}
    value={label.value}
    textAnchor="middle"
    verticalAnchor="middle"
    fill={label.fill}
    stroke={label.stroke}
    strokeWidth={props.strokeWidth}
    fontSize={props.fontSize}
    opacity={props.opacity}
    class={s.className}
  />
{/each}

<style>
  @layer components {
    /* Small text with a halo of the background around it, to read over roads and water */
    :global(:where(.lc-geo-tile-labels-text)) {
      font-size: 12px;
      stroke-width: 3px;
      stroke-linejoin: round;
      --fill-color: color-mix(
        in oklab,
        var(--color-surface-content, currentColor) 80%,
        transparent
      );
      --stroke-color: var(--color-surface-100, light-dark(white, black));
    }
  }
</style>
