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
  {@const { icon } = label}
  {@const parts = s.partsOf(label)}
  {@const iconOpacity = (icon?.opacity ?? props.opacity ?? 1) * parts.icon}
  {#if icon && iconOpacity > 0}
    <Image
      href={icon.href}
      x={label.x + (icon.dx ?? 0)}
      y={label.y + (icon.dy ?? 0)}
      width={icon.width}
      height={icon.height}
      opacity={iconOpacity}
    />
  {/if}
  {#if label.value}
    {#each parts.texts as text (text.key)}
      <Text
        x={label.path ? undefined : label.x + text.x}
        y={label.path ? undefined : label.y + text.y}
        value={label.value}
        path={label.path}
        startOffset={label.path ? '50%' : undefined}
        truncate={false}
        lineHeight="{s.lineHeight}px"
        dominantBaseline={label.path ? 'middle' : undefined}
        textAnchor={text.anchor}
        verticalAnchor="middle"
        fill={label.fill}
        stroke={label.stroke}
        strokeWidth={props.strokeWidth}
        fontSize={props.fontSize}
        opacity={(props.opacity ?? 1) * text.opacity}
        class={s.className}
        style={props.style}
      />
    {/each}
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
