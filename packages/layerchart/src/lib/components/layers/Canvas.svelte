<script lang="ts" module>
  // aliased — `Facet` is the component rendering the panels
  import type { Facet as Panel } from '$lib/states/facet.svelte.js';
  import type { ChartState, ComponentNode } from '$lib/states/chart.svelte.js';

  type SSRCaptureTarget = {
    chartState?: ChartState<any, any, any>;
    rootNode?: ComponentNode;
  };

  export type CanvasPropsWithoutHTML = {
    /**
     * The `<canvas>` tag. Useful for bindings.
     *
     * @bindable
     */
    ref?: HTMLCanvasElement;

    /**
     * The `<canvas>`'s 2d context. Useful for bindings.
     *
     * @bindable
     */
    canvasContext?: CanvasRenderingContext2D;

    /**
     * Force the use of a software (instead of hardware accelerated) 2D canvas, which can
     * save memory when calling getImageData() frequently.
     *
     * @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext#willreadfrequently
     *
     * @default false
     */
    willReadFrequently?: boolean;

    /**
     * The `z-index` style to apply to the layer.
     *
     * @default 0
     */
    zIndex?: number;

    /**
     *
     * Whether pointer events should be enabled on the canvas.
     *
     * - `false`: `pointer-events: none;` will be set on the entire layer.
     * - `true`: pointer events will operate normally.
     *
     * @default true
     */
    pointerEvents?: boolean;

    /**
     * The content to display if canvas is not supported or cannot be rendered.
     * This can either be a string or a snippet with custom markup.
     */
    fallback?: string | Snippet;

    /**
     * Translate children to center of the canvas (useful for radial layouts).
     *
     * @default false
     */
    center?: boolean | 'x' | 'y';

    /**
     * Ignore TransformContext and the chart's `isometric` view.
     *
     * Useful to add static elements such as legends.
     *
     * `'x'` or `'y'` pins the layer along that axis only: it follows the chart's `canvas` pan and
     * zoom along the other (ex. `'y'` for column headers along the top that move across with the
     * chart).  What's drawn stretches along the followed axis with the zoom, `Text` excepted, which
     * keeps its size (its `width` stretching).
     *
     * @default false
     */
    ignoreTransform?: boolean | 'x' | 'y';

    /**
     * Disable the hit canvas (useful when animations are playing)
     *
     * @default false
     */
    disableHitCanvas?: boolean;

    /**
     * Show the hit canvas for debugging purposes.
     *
     * @default false
     */
    debug?: boolean;

    /** @internal Server-side capture target used by layerchart/server. */
    ssrCapture?: SSRCaptureTarget;

    /** @internal Server-side capture callback used by layerchart/server. */
    ssrCaptureCallback?: (data: SSRCaptureTarget) => void;

    children?: Snippet<
      [
        {
          ref: HTMLCanvasElement;
          canvasContext: CanvasRenderingContext2D | undefined;
          facet: Panel;
        },
      ]
    >;
  };

  export type CanvasProps = CanvasPropsWithoutHTML &
    Without<HTMLCanvasAttributes, CanvasPropsWithoutHTML>;
</script>

<script lang="ts">
  import Facet from '../Facet.svelte';
  import Group from '../Group/Group.canvas.svelte';
  import { onMount, untrack, type Snippet } from 'svelte';
  import { Logger, localPoint } from '@layerstack/utils';
  import { MediaQueryPresets } from '@layerstack/svelte-state';

  import { getChartContext } from '$lib/contexts/chart.js';
  import { setLayerContext, setLayerStretch, stretchOf } from '$lib/contexts/layer.js';
  import { setLayerIsometric } from '$lib/contexts/isometric.js';
  import { drawsFlatLayers, warnFlatLayer } from '$lib/views/view.js';
  import { getPixelColor, scaleCanvas } from '../../utils/canvas.js';
  import { getColorStr, rgbColorGenerator } from '../../utils/color.js';
  import type { HTMLCanvasAttributes, PointerEventHandler } from 'svelte/elements';
  import type { Without } from '$lib/utils/types.js';
  import {
    setCanvasContext,
    type CanvasContextValue,
    type ComponentRender,
  } from '$lib/contexts/canvas.js';
  import { paintOrder, renderTree } from '$lib/server/renderTree.js';
  import { elementAttributes } from '$lib/utils/attributes.js';

  let {
    ref: refProp = $bindable(),
    canvasContext: canvasContextProp = $bindable(),
    ssrCapture,
    ssrCaptureCallback,
    willReadFrequently = false,
    debug = false,
    zIndex = 0,
    pointerEvents = true,
    fallback,
    center = false,
    ignoreTransform = false,
    disableHitCanvas = false,
    class: className,
    children: childrenProp,
    onclick,
    ondblclick,
    onpointerenter,
    onpointermove,
    onpointerleave,
    onpointerdown,
    ontouchmove,
    ...restProps
  }: CanvasProps = $props();

  let ref = $state<HTMLCanvasElement>();
  let context = $state<CanvasRenderingContext2D>();

  $effect.pre(() => {
    refProp = ref;
  });

  $effect.pre(() => {
    canvasContextProp = context;
  });

  const ctx = getChartContext();

  /** Pan / zoom, the isometric view, and `center` — the one matrix the layer draws through */
  const matrix = $derived(ctx.layerMatrix({ ignoreTransform, center }));

  const logger = new Logger('Canvas');

  // Root node for the component tree — children register via ctx.registerComponent
  const rootNode = ctx.registerComponent({ name: 'Canvas', kind: 'group' });
  let pendingInvalidation = false;
  let frameId: number | undefined;

  /**
   * HitCanvas
   */
  let hitCanvasElement = $state<HTMLCanvasElement>();
  let hitCanvasContext = $state<CanvasRenderingContext2D>();
  let colorGenerator = rgbColorGenerator();
  let activeCanvas = $state(false);
  let lastActiveNode: ComponentNode | null | undefined = null;

  const nodeByColor = new Map<string, ComponentNode>();

  function getPointerNode(e: PointerEvent | MouseEvent | TouchEvent) {
    const { x, y } = localPoint(e);
    const color = getPixelColor(hitCanvasContext!, x, y);
    const colorKey = getColorStr(color);
    const node = nodeByColor.get(colorKey);
    logger.debug({ colorKey, node, nodeByColor });
    return node;
  }

  type EventName = keyof NonNullable<ComponentRender['events']>;

  /**
   * Walk up the component tree from a node and call the given event on any
   * ancestor groups that have a handler for it, simulating DOM event bubbling.
   */
  function bubbleEvent(node: ComponentNode | null | undefined, eventName: EventName, e: Event) {
    // Fire event on the hit node itself
    (node?.canvasRender?.events?.[eventName] as ((e: Event) => void) | null | undefined)?.(e);
    // Bubble up to ancestor groups
    let ancestor = node?.parent;
    while (ancestor) {
      const handler =
        ancestor.kind === 'group'
          ? (ancestor.canvasRender?.events?.[eventName] as ((e: Event) => void) | null | undefined)
          : undefined;
      handler?.(e);
      ancestor = ancestor.parent;
    }
  }

  const onPointerMove: PointerEventHandler<Element> = (e) => {
    activeCanvas = true;
    const node = getPointerNode(e);

    if (node != lastActiveNode) {
      // TODO: Should `pointerleave`/`pointerout` and `pointerenter`/`pointerover` be handled differently?
      if (lastActiveNode) {
        bubbleEvent(lastActiveNode, 'pointerleave', e);
        bubbleEvent(lastActiveNode, 'pointerout', e);
      }

      bubbleEvent(node, 'pointerenter', e);
      bubbleEvent(node, 'pointerover', e);
    }
    bubbleEvent(node, 'pointermove', e);

    lastActiveNode = node;
  };

  const onPointerLeave: PointerEventHandler<Element> = (e) => {
    // Pointer outside of canvas

    // Call last active component `pointerleave` event in case it was not triggered by hit canvas (quickly exiting canvas element before `pointermove` is triggered)
    bubbleEvent(lastActiveNode, 'pointerleave', e);
    bubbleEvent(lastActiveNode, 'pointerout', e);

    lastActiveNode = null;
    activeCanvas = false;
  };
  /**
   * end HitCanvas
   */

  // Invalidate/redraw if color scheme changes, either via browser `prefers-color-scheme` (including emulation) or by changing `<html class="dark">` or `<html data-theme="...">`
  if (typeof window !== 'undefined') {
    const { dark } = new MediaQueryPresets();
    $effect(() => {
      dark.current;
      untrack(() => canvasContext.invalidate());
    });
    $effect(() => {
      const observer = new MutationObserver(() => canvasContext.invalidate());
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
      return () => observer.disconnect();
    });
  }

  onMount(() => {
    context = ref?.getContext('2d', { willReadFrequently }) as CanvasRenderingContext2D;

    hitCanvasContext = hitCanvasElement?.getContext('2d', {
      willReadFrequently: false, // Explicitly set to `false` to resolve pixel artifacts between fill and stroke with the same color (issue #372)
    }) as CanvasRenderingContext2D;

    return () => {
      if (frameId) {
        cancelAnimationFrame(frameId);
      }
    };
  });

  function update() {
    if (!context) return;

    // scale main canvas
    scaleCanvas(context, ctx.containerWidth, ctx.containerHeight);
    context.clearRect(0, 0, ctx.containerWidth, ctx.containerHeight);

    // apply padding translation
    context.translate(ctx.padding.left ?? 0, ctx.padding.top ?? 0);

    // Shared with the tooltip's pointer lookups, so what's drawn and what's hit agree
    if (matrix) {
      const { a, b, c, d, e, f } = matrix;
      context.transform(a, b, c, d, e, f);
    }

    // Recursively render the component tree with proper save/restore scoping
    renderTree(context, rootNode);

    /*
     * Sync hit canvas with main canvas
     */
    if (hitCanvasContext) {
      const inactiveMoving = !activeCanvas && ctx.transform.moving;
      if (disableHitCanvas || ctx.transform.dragging || inactiveMoving) {
        // Skip rendering hit canvas
        hitCanvasContext.clearRect(0, 0, ctx.containerWidth, ctx.containerHeight);
      } else {
        // scale hit canvas to match main canvas
        scaleCanvas(hitCanvasContext, ctx.containerWidth, ctx.containerHeight);
        hitCanvasContext.clearRect(0, 0, ctx.containerWidth, ctx.containerHeight);

        // sync transform with main canvas (padding, center, zoom already applied)
        hitCanvasContext.setTransform(context.getTransform());

        // reset color generator and node map
        colorGenerator = rgbColorGenerator();
        nodeByColor.clear();

        // render hit canvas tree
        renderHitTree(hitCanvasContext, rootNode);
      }
    }

    pendingInvalidation = false;
  }

  function nodeHasEvents(node: ComponentNode) {
    return node.canvasRender?.events && Object.values(node.canvasRender.events).some((d) => d);
  }

  /**
   * Recursively render the hit canvas tree for pointer event detection.
   * Renders components that have event handlers (or whose ancestor group does), using unique colors.
   */
  function renderHitTree(
    hitCtx: CanvasRenderingContext2D,
    node: ComponentNode,
    ancestorHasEvents = false
  ) {
    if (node.kind === 'group' && node.canvasRender) {
      const groupHasEvents = ancestorHasEvents || nodeHasEvents(node);
      // Group: apply transform, recurse children (scoped by save/restore)
      hitCtx.save();
      node.canvasRender.render(hitCtx);
      for (const child of paintOrder(node)) {
        renderHitTree(hitCtx, child, groupHasEvents);
      }
      hitCtx.restore();
    } else if (node.canvasRender) {
      if (nodeHasEvents(node) || ancestorHasEvents) {
        const color = getColorStr(colorGenerator.next().value);
        const styleOverrides = { styles: { fill: color, stroke: color, _fillOpacity: 0.1 } };

        hitCtx.save();
        node.canvasRender.render(hitCtx, styleOverrides);
        hitCtx.restore();

        nodeByColor.set(color, node);
      }
    } else {
      // Non-rendering node: recurse children
      for (const child of paintOrder(node)) {
        renderHitTree(hitCtx, child, ancestorHasEvents);
      }
    }
  }

  function createCanvasContext(): CanvasContextValue {
    // Legacy register method — registration is now handled by the component tree
    // via registerComponent. Keep for interface compatibility.
    function register<T extends Element>(_component: ComponentRender<T>) {
      return () => {};
    }

    function invalidate() {
      if (pendingInvalidation) return;
      if (typeof requestAnimationFrame === 'undefined') return;
      pendingInvalidation = true;
      frameId = requestAnimationFrame(update);
    }

    function getRootNode() {
      return rootNode;
    }

    return { register, invalidate, getRootNode };
  }

  function captureSSR() {
    if (typeof window !== 'undefined') return '';
    if (!ssrCapture && !ssrCaptureCallback) return '';

    const captured: SSRCaptureTarget = {
      chartState: ctx,
      rootNode,
    };

    if (ssrCapture) {
      Object.assign(ssrCapture, captured);
    }

    ssrCaptureCallback?.(captured);
    return '';
  }

  const canvasContext = createCanvasContext();

  $effect.pre(() => {
    [
      ctx.height,
      ctx.width,
      ctx.containerHeight,
      ctx.containerWidth,
      ctx.transform.dragging,
      matrix,
    ];
    canvasContext.invalidate();
  });

  setCanvasContext(canvasContext);
  setLayerContext('canvas');
  setLayerIsometric(() => (ignoreTransform ? null : ctx.isometricMatrix));
  // Pinned along one axis: what's drawn stretches along the other, which text undoes
  setLayerStretch(() =>
    typeof ignoreTransform === 'string' ? stretchOf(ctx.axisTransformMatrix(ignoreTransform)) : null
  );

  // A 3D view (`perspective`) has nothing for a flat layer to draw through
  $effect(() => {
    if (!ignoreTransform && !drawsFlatLayers(ctx.view)) warnFlatLayer('canvas', ctx.view!);
  });

  const attributes = $derived(elementAttributes(restProps));
</script>

<canvas
  bind:this={ref}
  style:z-index={zIndex}
  class={['lc-layout-canvas', className]}
  class:disablePointerEvents={pointerEvents === false}
  onclick={(e) => {
    const node = getPointerNode(e);
    bubbleEvent(node, 'click', e);
    onclick?.(e);
  }}
  ondblclick={(e) => {
    const node = getPointerNode(e);
    bubbleEvent(node, 'dblclick', e);
    ondblclick?.(e);
  }}
  onpointerdown={(e) => {
    const node = getPointerNode(e);
    bubbleEvent(node, 'pointerdown', e);
    onpointerdown?.(e);
  }}
  onpointerenter={(e) => {
    onpointerenter?.(e);
    onPointerMove(e);
  }}
  onpointermove={(e) => {
    onpointermove?.(e);
    onPointerMove(e);
  }}
  onpointerleave={(e) => {
    onpointerleave?.(e);
    onPointerLeave(e);
  }}
  ontouchmove={(e) => {
    // Prevent touch from interfering with pointer if over data
    if (lastActiveNode) {
      e.preventDefault();
    }

    const node = getPointerNode(e);
    bubbleEvent(node, 'touchmove', e);
  }}
  {...attributes}
>
  {#if fallback}
    {#if typeof fallback === 'function'}
      {@render fallback()}
    {:else}
      {fallback}
    {/if}
  {/if}
</canvas>

<!-- Hit canvas used for hidden context -->
<canvas bind:this={hitCanvasElement} class="lc-hit-canvas" class:debug></canvas>

<Facet {Group}>
  {#snippet children({ facet })}
    {@render childrenProp?.({ ref: ref!, canvasContext: context, facet })}
  {/snippet}
</Facet>
{captureSSR()}

<style>
  @layer base {
    :where(.lc-layout-canvas) {
      position: absolute;
      inset: 0;

      &.disablePointerEvents {
        pointer-events: none;
      }
    }

    :where(.lc-hit-canvas) {
      position: absolute;
      inset: 0;
      pointer-events: none; /* events handled by main canvas */
      image-rendering: pixelated; /* https://developer.mozilla.org/en-US/docs/Web/CSS/image-rendering */

      opacity: 0;
      &.debug {
        border: 1px solid var(--color-danger, red);
        opacity: 1;
      }
    }
  }
</style>
