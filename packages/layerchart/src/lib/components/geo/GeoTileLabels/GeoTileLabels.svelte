<script lang="ts" module>
  export type {
    GeoTileLabel,
    GeoTileLabelsProps,
    GeoTileLabelsPropsWithoutHTML,
  } from './GeoTileLabels.shared.svelte.js';
</script>

<!--
  @component
  Labels a `GeoTile`'s vector tile points (ex. places, peaks) and lines (ex. streets), on screen
  above the tiles: their `name` (or `value`), those overlapping a higher `priority` one left out.
-->
<script lang="ts">
  import Image from '../../Image/Image.svelte';
  import Text from '../../Text/Text.svelte';
  import { GeoTileLabelsState, type GeoTileLabelsProps } from './GeoTileLabels.shared.svelte.js';

  let props: GeoTileLabelsProps = $props();

  const s = new GeoTileLabelsState(() => props);
</script>

{#each s.labels as label (label.key)}
  {@const fade = s.opacityOf(label)}
  {@const iconOpacity = (label.icon?.opacity ?? props.opacity ?? 1) * fade}
  {@const textOpacity = (props.opacity ?? 1) * fade}
  <!-- (Those as yet see-through, ex. a style's fading in as the map zooms, left out) -->
  {#if label.icon && iconOpacity > 0}
    <Image
      href={label.icon.href}
      x={label.icon.x + label.icon.width / 2}
      y={label.icon.y + label.icon.height / 2}
      width={label.icon.width}
      height={label.icon.height}
      opacity={iconOpacity}
    />
  {/if}
  {#if label.value && textOpacity > 0}
    <Text
      x={label.path ? undefined : label.x}
      y={label.path ? undefined : label.y}
      value={label.value}
      path={label.path}
      startOffset={label.path ? '50%' : undefined}
      truncate={false}
      dominantBaseline={label.path ? 'middle' : undefined}
      textAnchor="middle"
      verticalAnchor="middle"
      fill={label.fill}
      stroke={label.stroke}
      strokeWidth={props.strokeWidth}
      fontSize={props.fontSize}
      opacity={textOpacity}
      class={s.className}
    />
  {/if}
{/each}

<style>
  @layer components {
    /* Small text with a halo of the background around it, to read over roads and water */
    /* (Beneath a given `fontSize` / `strokeWidth`: an Svg attribute yields to any CSS) */
    :global(:where(.lc-geo-tile-labels-text):not([font-size])) {
      font-size: 12px;
    }
    :global(:where(.lc-geo-tile-labels-text):not([stroke-width])) {
      stroke-width: 3px;
    }
    :global(:where(.lc-geo-tile-labels-text)) {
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
