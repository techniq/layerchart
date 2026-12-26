<script lang="ts" module>
  export type { EllipseProps, EllipsePropsWithoutHTML } from './Ellipse.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import { resolveColorProp, resolveStyleProp } from '$lib/utils/dataProp.js';
  import { elementAttributes } from '$lib/utils/attributes.js';
  import { EllipseState, ellipseMarkInfo, type EllipseProps } from './Ellipse.shared.svelte.js';

  // `rotate` turns the ellipse below, and `z` raises it — not HTML attributes
  let { rotate, z, ...rest }: EllipseProps = $props();

  const c = new EllipseState(() => ({ ...rest, z }) as EllipseProps);

  c.chartCtx.registerComponent({
    name: 'Ellipse',
    kind: 'mark',
    markInfo: () => ellipseMarkInfo(rest as EllipseProps, c.dataMode),
  });

  const attributes = $derived(elementAttributes(rest));
</script>

{#if c.dataMode}
  {#each c.resolvedItems as item (item.key)}
    {const resolvedFill = $derived(resolveColorProp(rest.fill, item.d, c.chartCtx.cScale))}
    {const resolvedStroke = $derived(resolveColorProp(rest.stroke, item.d, c.chartCtx.cScale))}
    {const resolvedStrokeWidth = $derived(resolveStyleProp(rest.strokeWidth, item.d))}
    {const resolvedOpacity = $derived(resolveStyleProp(rest.opacity, item.d))}
    {const resolvedClass = $derived(resolveStyleProp(rest.class, item.d))}
    {const resolvedBorderWidth = $derived(
      resolvedStrokeWidth != null
        ? `${resolvedStrokeWidth}px`
        : resolvedStroke != null
          ? '1px'
          : undefined
    )}
    <div
      {...attributes}
      style:position="absolute"
      style:left="{item.cx}px"
      style:top="{item.cy}px"
      style:width="{item.rx * 2}px"
      style:height="{item.ry * 2}px"
      style:border-radius="50%"
      style:background={resolvedFill}
      style:background-origin="border-box"
      style:opacity={resolvedOpacity}
      style:border-width={resolvedBorderWidth}
      style:border-color={resolvedStroke}
      style:border-style="solid"
      style:transform="translate(-50%, -50%) rotate({rotate ?? 0}deg)"
      class={clsx('lc-ellipse', resolvedClass)}
    ></div>
  {/each}
{:else}
  <div
    {...attributes}
    style:position="absolute"
    style:left="{c.motionCx}px"
    style:top="{c.motionCy}px"
    style:width="{c.motionRx * 2}px"
    style:height="{c.motionRy * 2}px"
    style:border-radius="50%"
    style:background={c.staticFill}
    style:background-origin="border-box"
    style:opacity={c.staticOpacity}
    style:border-width={c.staticBorderWidth}
    style:border-color={c.staticStroke}
    style:border-style="solid"
    style:transform="translate(-50%, -50%) rotate({rotate ?? 0}deg)"
    class={clsx('lc-ellipse', c.staticClassName)}
  ></div>
{/if}

<style>
  @layer base {
    :global(:where(.lc-ellipse)) {
      --fill-color: var(--color-surface-content, currentColor);
      --stroke-color: initial;
    }

    :global(:where(.lc-layout-html .lc-ellipse)) {
      box-sizing: border-box;
    }
    :global(:where(.lc-layout-html .lc-ellipse):not([background])) {
      background: var(--fill-color);
    }
    :global(:where(.lc-layout-html .lc-ellipse):not([border-color])) {
      border-color: var(--stroke-color);
    }
  }
</style>
