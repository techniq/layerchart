<script lang="ts" module>
  // aliased — `Facet` is the component rendering the panels
  import type { Facet as Panel } from '$lib/states/facet.svelte.js';
  import type { Snippet } from 'svelte';
  import type { Without } from '$lib/utils/types.js';
  import type { SVGAttributes } from 'svelte/elements';

  type SVGPropsWithoutHTML = {
    /**
     * A reference to the layer's `<svg>` tag.
     *
     * @bindable
     */
    ref?: SVGSVGElement;

    /**
     * A reference to the layer's `<g>` tag.
     *
     * @bindable
     */
    innerRef?: SVGGElement;

    /**
     * The layer's z-index.
     */
    zIndex?: number;

    /**
     * Set this to `false` to set `pointer-events: none;` on the entire layer.
     */
    pointerEvents?: boolean;

    /**
     * A string passed to the `viewBox` property on the `<svg>` tag.
     */
    viewBox?: string;

    /**
     * Shorthand to set the contents of `<title></title>` for accessibility.
     * You can also set arbitrary HTML via the title snippet but this is a convenient shorthand.
     */
    title?: string | Snippet;

    /**
     * The inner content of the `<defs>` tag.
     */
    defs?: Snippet;

    /**
     * Translate children to center (useful for radial layouts)
     */
    center?: boolean | 'x' | 'y';

    /**
     * Ignore TransformContext and the chart's `isometric` view.
     * Useful to add static elements such as legends.
     *
     * `'x'` or `'y'` pins the layer along that axis only: it follows the chart's `canvas` pan and
     * zoom along the other (ex. `'y'` for column headers along the top that move across with the
     * chart).  What's drawn stretches along the followed axis with the zoom, `Text` excepted, which
     * keeps its size (its `width` stretching).
     */
    ignoreTransform?: boolean | 'x' | 'y';

    /**
     * Whether to clip overflow content.
     * When true, sets `overflow: hidden` on the SVG.
     *
     * Defaults to clipping when the chart has a `transform`, as panning and zooming carry what's
     * drawn past its edges.
     *
     * @default true with a chart `transform`, else false
     */
    clip?: boolean;

    children?: Snippet<[{ ref: SVGElement; facet: Panel }]>;
  };

  export type SVGProps = SVGPropsWithoutHTML &
    Without<SVGAttributes<SVGElement>, SVGPropsWithoutHTML>;
</script>

<script lang="ts">
  import Facet from '../Facet.svelte';
  import Group from '../Group/Group.svg.svelte';
  import { getChartContext } from '$lib/contexts/chart.js';
  import { setLayerContext, setLayerStretch, stretchOf } from '$lib/contexts/layer.js';
  import { setLayerIsometric } from '$lib/contexts/isometric.js';
  import { drawsFlatLayers, warnFlatLayer } from '$lib/views/view.js';
  import { matrixToString } from '$lib/utils/isometric.js';
  import { elementAttributes } from '$lib/utils/attributes.js';

  let {
    ref: refProp = $bindable(),
    innerRef: innerRefProp = $bindable(),
    zIndex = 0,
    pointerEvents,
    viewBox,
    ignoreTransform = false,
    center = false,
    clip,
    class: className,
    title,
    defs,
    children: childrenProp,
    ...restProps
  }: SVGProps = $props();

  let ref = $state<SVGSVGElement>();
  let innerRef = $state<SVGGElement>();

  $effect.pre(() => {
    refProp = ref;
  });
  $effect.pre(() => {
    innerRefProp = innerRef;
  });

  const ctx = getChartContext();

  // Shared with the tooltip's pointer lookups, so what's drawn and what's hit agree
  const matrix = $derived(ctx.layerMatrix({ ignoreTransform, center }));

  setLayerContext('svg');
  setLayerIsometric(() => (ignoreTransform ? null : ctx.isometricMatrix));
  // Pinned along one axis: what's drawn stretches along the other, which text undoes
  setLayerStretch(() =>
    typeof ignoreTransform === 'string' ? stretchOf(ctx.axisTransformMatrix(ignoreTransform)) : null
  );

  // A 3D view (`perspective`) has nothing for a flat layer to draw through
  $effect(() => {
    if (!ignoreTransform && !drawsFlatLayers(ctx.view)) warnFlatLayer('svg', ctx.view!);
  });

  const clipped = $derived(clip ?? (ctx.props.transform?.mode ?? 'none') !== 'none');

  const attributes = $derived(elementAttributes(restProps));
</script>

<svg
  bind:this={ref}
  {viewBox}
  width={ctx.containerWidth}
  height={ctx.containerHeight}
  style:z-index={zIndex}
  class={['lc-layout-svg', className]}
  class:disablePointerEvents={pointerEvents === false}
  class:clip={clipped}
  class:stretched={typeof ignoreTransform === 'string'}
  role="figure"
  {...attributes}
>
  {#if typeof title === 'function'}
    {@render title()}
  {:else if title}
    <title class="lc-layout-svg-title">{title}</title>
  {/if}

  <defs>
    {@render defs?.()}
  </defs>

  <g
    bind:this={innerRef}
    class="lc-layout-svg-g"
    transform="translate({ctx.padding.left}, {ctx.padding.top})"
  >
    <!-- Always rendered, so turning a transform on or off doesn't remount everything inside -->
    <g transform={matrix ? matrixToString(matrix) : undefined} class="lc-layout-svg-g-transform">
      <Facet {Group}>
        {#snippet children({ facet })}
          {@render childrenProp?.({ ref: ref!, facet })}
        {/snippet}
      </Facet>
    </g>
  </g>
</svg>

<style>
  @layer base {
    :where(.lc-layout-svg) {
      position: absolute;
      inset: 0;
      overflow: visible; /* match html and allow viewing outside of bounds (useful for axis that leak and general debugging)*/

      &.disablePointerEvents {
        pointer-events: none;
      }

      &.clip {
        overflow: hidden;
      }

      /* Pinned along one axis, what's drawn stretches along the other: strokes keep their width */
      &.stretched :global(:where(path, line, rect, circle, ellipse, polyline, polygon)) {
        vector-effect: non-scaling-stroke;
      }
    }
  }
</style>
