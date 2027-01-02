<script lang="ts" module>
  export type { EllipseProps, EllipsePropsWithoutHTML } from './Ellipse.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import { resolveColorProp, resolveStyleProp } from '$lib/utils/dataProp.js';
  import { elementAttributes } from '$lib/utils/attributes.js';
  import { EllipseState, ellipseMarkInfo, type EllipseProps } from './Ellipse.shared.svelte.js';

  let {
    ref: refProp = $bindable(),
    // Pull out props that collide with `<ellipse>` SVG attribute names
    cx,
    cy,
    rx: rxProp,
    ry: ryProp,
    rotate,
    z,
    ...rest
  }: EllipseProps = $props();

  const c = new EllipseState(
    () => ({ cx, cy, rx: rxProp, ry: ryProp, z, ...rest }) as EllipseProps
  );

  let ref = $state<SVGEllipseElement>();

  $effect.pre(() => {
    refProp = ref;
  });

  c.chartCtx.registerComponent({
    name: 'Ellipse',
    kind: 'mark',
    markInfo: () =>
      ellipseMarkInfo({ cx, cy, rx: rxProp, ry: ryProp, ...rest } as EllipseProps, c.dataMode),
  });

  const attributes = $derived(elementAttributes(rest));
</script>

{#if c.dataMode}
  {#each c.resolvedItems as item (item.key)}
    {@const resolvedFill = resolveColorProp(rest.fill, item.d, c.chartCtx.cScale)}
    {@const resolvedStroke = resolveColorProp(rest.stroke, item.d, c.chartCtx.cScale)}
    {@const resolvedFillOpacity = resolveStyleProp(rest.fillOpacity, item.d)}
    {@const resolvedStrokeWidth = resolveStyleProp(rest.strokeWidth, item.d)}
    {@const resolvedOpacity = resolveStyleProp(rest.opacity, item.d)}
    {@const resolvedClass = resolveStyleProp(rest.class, item.d)}
    <ellipse
      stroke-opacity={resolveStyleProp(rest.strokeOpacity, item.d)}
      {...attributes}
      cx={item.cx}
      cy={item.cy}
      rx={item.rx}
      ry={item.ry}
      transform={rotate ? `rotate(${rotate}, ${item.cx}, ${item.cy})` : undefined}
      fill={resolvedFill}
      fill-opacity={resolvedFillOpacity}
      stroke={resolvedStroke}
      stroke-width={resolvedStrokeWidth}
      opacity={resolvedOpacity}
      class={clsx('lc-ellipse', resolvedClass)}
    />
  {/each}
{:else}
  <ellipse
    stroke-opacity={c.staticStrokeOpacity}
    {...attributes}
    bind:this={ref}
    cx={c.motionCx}
    cy={c.motionCy}
    rx={c.motionRx}
    ry={c.motionRy}
    transform={rotate ? `rotate(${rotate}, ${c.motionCx}, ${c.motionCy})` : undefined}
    fill={c.staticFill}
    fill-opacity={c.staticFillOpacity}
    stroke={c.staticStroke}
    stroke-width={c.staticStrokeWidth}
    opacity={c.staticOpacity}
    class={clsx('lc-ellipse', c.staticClassName)}
  />
{/if}

<style>
  @layer base {
    :global(:where(.lc-ellipse)) {
      --fill-color: var(--color-surface-content, currentColor);
      --stroke-color: initial;
    }

    /* Svg | Canvas layers */
    :global(:where(.lc-layout-svg .lc-ellipse, svg.lc-ellipse):not([fill])) {
      fill: var(--fill-color);
    }
    :global(:where(.lc-layout-svg .lc-ellipse, svg.lc-ellipse):not([stroke])) {
      stroke: var(--stroke-color);
    }
  }
</style>
