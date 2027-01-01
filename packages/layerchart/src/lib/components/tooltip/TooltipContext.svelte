<script lang="ts" module>
  import type { HTMLAttributes } from 'svelte/elements';
  import { asAny, type Without } from '$lib/utils/types.js';
  import type { TooltipState as TooltipStateType } from '$lib/states/tooltip.svelte.js';
  import type { Accessor } from '$lib/utils/common.js';

  export type TooltipMode =
    | 'bisect-x' // requires values to be sorted
    | 'bisect-y' // requires values to be sorted
    | 'band'
    | 'facet' // the panel as the band, for a band scale grouped by `fx` / `fy`
    | 'bisect-band' // requires values to be sorted
    | 'bounds'
    | 'voronoi'
    | 'quadtree'
    | 'quadtree-x' // ignores y values (constant 0)
    | 'quadtree-y' // ignores x values (constant 0)
    | 'manual';

  type TooltipContextPropsWithoutHTML<T = any> = {
    /**
     * The tooltip interaction mode
     * @default 'manual'
     */
    mode?: TooltipMode;

    /**
     * Method to find tooltip data
     * @default 'closest'
     */
    findTooltipData?: 'closest' | 'left' | 'right';

    /**
     * Similar to d3-selection's raise, re-insert the e.target as the last child of its parent, so
     * to be the top-most element
     * @default false
     */
    raiseTarget?: boolean;

    /**
     * Lock tooltip (keep open, do not update on mouse movement). Allows for clicking on tooltip
     * @default false
     */
    locked?: boolean;

    /**
     * Controls the touch event behavior on the tooltip container.
     * By default uses `pan-y` to allow verticle scrolling but horizontal scrubbing.
     * Use `none` to disable all touch events (useful for improved transform/geo charts interactions)
     * @default 'pan-y'
     */
    touchEvents?: 'none' | 'pan-x' | 'pan-y' | 'auto';

    /**
     * quadtree search or voronoi clip radius
     * @default Infinity
     */
    radius?: number;

    /**
     * Override the `x` accessor used for quadtree/voronoi hit detection.
     * Useful when the chart's `x` accessor returns an array of values and you
     * want hit detection at a specific endpoint.
     *
     * Accepts a string property name (e.g. `'POP_2015'`) or a function.
     */
    x?: Accessor;

    /**
     * Override the `y` accessor used for quadtree/voronoi hit detection.
     * See `x` above.
     */
    y?: Accessor;

    /**
     * Enable debug view (show hit targets, etc)
     * @default false
     */
    debug?: boolean;

    /**
     * Click handler for the tooltip
     * @default () => {}
     */
    onclick?: (e: MouseEvent, { data }: { data: any }) => any;

    /**
     * Exposed to allow binding in Chart
     * @default { x: 0, y: 0, data: null, show: showTooltip, hide: hideTooltip, mode }
     */
    state?: TooltipStateType<T>;

    /**
     * Delay in ms before hiding tooltip
     * @default 0
     */
    hideDelay?: number;

    /**
     * A reference to the tooltip container element.
     *
     * @bindable
     */
    ref?: HTMLElement;

    children?: Snippet<[{ state: TooltipStateType<T> }]>;

    /**
     * `TooltipRects`, from a chart whose default mode needs it — loaded when first used without it
     *
     * @internal
     */
    Rects?: Component<any>;
  };

  export type TooltipContextProps<T = any> = TooltipContextPropsWithoutHTML<T> &
    Without<HTMLAttributes<HTMLElement>, TooltipContextPropsWithoutHTML<T>>;
</script>

<script lang="ts" generics="TData = any">
  import type { Component, Snippet } from 'svelte';
  import type { Facet } from '$lib/states/facet.svelte.js';
  import { localPoint } from '@layerstack/utils';

  import { getChartContext } from '$lib/contexts/chart.js';
  import { scaleInvert } from '$lib/utils/scales.svelte.js';
  import { cartesianToPolar } from '$lib/utils/math.js';
  import { raise } from '$lib/utils/chart.js';
  import { TooltipState, type TooltipShowOptions } from '$lib/states/tooltip.svelte.js';
  import { dataCoords, findDatumByValue, panelData } from '$lib/utils/tooltip.js';
  import { applyMatrix, invertMatrix } from '$lib/utils/isometric.js';
  import { accessor, findRelatedData } from '$lib/utils/common.js';
  import { getSettings } from '$lib/contexts/settings.js';

  const ctx = getChartContext<any>();
  const settings = getSettings();

  let {
    ref: refProp = $bindable(),
    debug: debugProp,
    findTooltipData = 'closest',
    hideDelay = 0,
    locked = false,
    touchEvents = 'pan-y',
    mode = 'manual',
    onclick = () => {},
    radius = Infinity,
    raiseTarget = false,
    state: stateProp = $bindable() as TooltipStateType<TData>,
    x: xProp,
    y: yProp,
    children,
    Rects,
  }: TooltipContextProps<TData> = $props();

  let ref = $state<HTMLElement>();
  $effect.pre(() => {
    refProp = ref;
  });

  const tooltipState = new TooltipState<TData>(mode, showTooltip, hideTooltip);
  stateProp = tooltipState;

  /**
   * Both modes resolve through a hit rect over the band.  They differ only in what that rect
   * covers — `facetBand` decides that — so everything else here treats them alike, and `facet`
   * falls back to a rect per bar wherever the panel isn't the band.
   */
  const isBandMode = mode === 'band' || mode === 'facet';

  const isQuadtreeMode = (mode: TooltipMode) => mode.startsWith('quadtree');
  /** Finds the nearest point in the `quadtree` modes, once loaded */
  let quadtree = $state.raw<ReturnType<typeof import('./TooltipQuadtree.svelte').default>>();

  const debug = $derived(debugProp ?? settings.debug);

  /*
		TODO: Defaults to consider (if possible to detect scale type, which might not be possible)
		- scaleTime / scaleLinear: bisect
		- scaleTime / scaleLinear (multi/stack): bisect
		- scaleTime / scaleBand: bisect (or band)
		- scaleTime (multi) / scaleBand: bounds (or possible band if not overlapping)
		- scaleBand, scaleLinear: band (or bounds)
		- scaleBand, scaleLinear: band (or bounds) - multiple (overlapping) bars
		- scaleLinear, scaleLinear: voronoi (or quadtree)
	*/

  let hideTimeoutId: ReturnType<typeof setTimeout>;

  /**
   * Whether a hide was ignored because the tooltip was locked (ex. the pointer left while pinned),
   * and should be applied once it is unlocked.  Not reactive on purpose: only `locked` should
   * re-run the effect below.
   */
  let hideWhenUnlocked = false;

  $effect(() => {
    // Apply a hide ignored while locked.  On touch, a tap dispatches `pointerleave` before
    // `click`, so unpinning from `onclick` would otherwise leave the tooltip visible (but
    // unlocked) with nothing left to hide it.
    if (!locked && hideWhenUnlocked) {
      hideWhenUnlocked = false;
      hideTooltip();
    }
  });

  function resolveTooltipSeriesKey(series: any, seriesTooltipData: any) {
    if (
      mode === 'manual' &&
      ctx.series.isDefaultSeries &&
      series.key === 'default' &&
      series.data == null &&
      series.value != null &&
      seriesTooltipData != null
    ) {
      const dataKey = ctx.c?.(seriesTooltipData);
      if (typeof dataKey === 'string' || typeof dataKey === 'number') {
        return `${dataKey}`;
      }
    }

    return series.key;
  }

  /**
   * Guards shared by every `show*` entry point.  Returns `false` when the tooltip should not
   * update, and cancels a pending hide from a previous event loop otherwise.
   */
  function canShow() {
    if (isTransforming) {
      // Pointer gesture (drag/pinch) owns the pointer - do not show/update the tooltip
      hideTooltip();
      return false;
    }

    // Cancel hiding tooltip if from previous event loop
    if (hideTimeoutId) {
      clearTimeout(hideTimeoutId);
    }
    hideWhenUnlocked = false;

    // Ignore while locked (keep current position / data)
    return !locked;
  }

  /**
   * Whether a container-relative point falls outside the plot area (ex. within the chart's
   * padding).  Prevents showing the tooltip when interacting with axes, legends, etc.  For
   * voronoi/quadtree modes this is handled by the lookup finding no point, but for bisect modes
   * it has to be checked manually.
   */
  function isOutsidePlotArea(point: { x: number; y: number }) {
    return (
      ref !== undefined &&
      (point.x < ref.offsetLeft ||
        point.x > ref.offsetLeft + ref.offsetWidth ||
        point.y < ref.offsetTop ||
        point.y > ref.offsetTop + ref.offsetHeight)
    );
  }

  /**
   * A container-relative point resolved into the panel it lands in, with the point restated in
   * that panel's coordinates.
   *
   * Unfaceted charts land in the single full-size panel, so callers need no branch. Returns
   * `undefined` in the gap between panels, or off the floor of an `isometric` chart, where there's
   * nothing to resolve against.
   */
  function resolvePanel(point: { x: number; y: number }) {
    let x = point.x - ctx.padding.left;
    let y = point.y - ctx.padding.top;

    // Undo the layers' pan / zoom and `isometric` view, back to where the scales laid it out
    const matrix = ctx.layerMatrix();
    const inverse = matrix ? invertMatrix(matrix) : null;
    if (inverse) {
      const p = applyMatrix(inverse, { x, y });
      // Rounded, as inverting can push a point on the floor's edge just off it
      x = Math.round(p.x * 1e6) / 1e6;
      y = Math.round(p.y * 1e6) / 1e6;
    }

    const panel = ctx.facet.panelAt(x, y);
    return panel ? { panel, x: x - panel.x, y: y - panel.y } : undefined;
  }

  /** Find the data point at a container-relative pixel coordinate, using the configured `mode` */
  function findDataAtPoint(point: { x: number; y: number }) {
    const hit = resolvePanel(point);
    if (isQuadtreeMode(mode)) return quadtree?.find(point, hit);
    if (!hit) return undefined;

    const { panel } = hit;
    // Scales are shared across panels, so inverting is panel-relative
    const dataCtx = {
      flatData: panelData(ctx, panel),
      x: ctx.x,
      y: ctx.y,
      xScale: ctx.xScale,
      yScale: ctx.yScale,
    };

    switch (mode) {
      case 'bisect-x': {
        let xValueAtPoint: any;
        if (ctx.radial) {
          // Assume radial is always centered
          const { radians } = cartesianToPolar(hit.x - ctx.width / 2, hit.y - ctx.height / 2);
          xValueAtPoint = scaleInvert(ctx.xScale, radians);
        } else {
          xValueAtPoint = scaleInvert(ctx.xScale, hit.x);
        }

        return findDatumByValue(dataCtx, { x: xValueAtPoint }, { mode, findTooltipData });
      }

      case 'bisect-y': {
        // `y` value at pointer coordinate
        const yValueAtPoint = scaleInvert(ctx.yScale, hit.y);

        return findDatumByValue(dataCtx, { y: yValueAtPoint }, { mode, findTooltipData });
      }

      case 'bisect-band': {
        // `x` and `y` values at pointer coordinate
        const xValueAtPoint = scaleInvert(ctx.xScale, hit.x);
        const yValueAtPoint = scaleInvert(ctx.yScale, hit.y);

        return findDatumByValue(dataCtx, { x: xValueAtPoint, y: yValueAtPoint }, { mode, findTooltipData }); // prettier-ignore
      }

      default:
        return undefined;
    }
  }

  /** Resolve the per-series values shown in the tooltip for a data point */
  function resolveSeries(tooltipData: any) {
    // For quadtree/voronoi modes, the tooltip finds a single specific point (by x+y proximity),
    // so only the owning series should be matched. For bisect and quadtree-x/y modes,
    // the tooltip finds by a single axis position and all series at that position should show values.
    const isSinglePointMode = mode === 'quadtree' || mode === 'voronoi';
    // The same `x` recurs in every panel, so a series' own rows are matched in the hovered one's
    const panel = ctx.facet.enabled ? ctx.facet.panels.find((p) => p.has(tooltipData)) : undefined;

    return ctx.series.series.map((s) => {
      // Find related data point for this series (if series has its own data)
      const seriesTooltipData = s.data
        ? isSinglePointMode
          ? tooltipData?.seriesKey != null
            ? s.key === tooltipData.seriesKey
              ? tooltipData
              : undefined
            : s.data.includes(tooltipData)
              ? tooltipData
              : undefined
          : findRelatedData(s.data, tooltipData, ctx.x, panel?.has)
        : tooltipData;

      const valueAcc = accessor(
        s.value ?? (s.data ? (ctx.props.y ?? ctx.props.x ?? asAny(ctx.y) ?? asAny(ctx.x)) : s.key)
      );

      // Extract value from the data
      const value = seriesTooltipData ? valueAcc(seriesTooltipData) : undefined;

      const seriesKey = resolveTooltipSeriesKey(s, seriesTooltipData);

      // When user explicitly provides cScale, prefer scale-derived color (e.g. gradient encoding).
      // Otherwise prefer series-defined color (e.g. BarChart with explicit series colors).
      const scaleColor = ctx.cScale?.(ctx.c(tooltipData));
      const color = ctx.props.cScale ? (scaleColor ?? s.color) : (s.color ?? scaleColor);

      return {
        key: seriesKey,
        label: s.label ?? (seriesKey !== 'default' ? seriesKey : 'value'),
        value: value,
        color,
        visible:
          seriesKey === s.key
            ? ctx.series.isVisible(s.key)
            : ctx.series.selectedKeys.isEmpty() || ctx.series.selectedKeys.isSelected(seriesKey),
        config: s,
      };
    });
  }

  /** Commit a resolved data point to the tooltip state, or hide if there is none */
  function applyTooltip(
    point: { x: number; y: number },
    tooltipData: any,
    options: {
      source?: string | symbol | null;
      suppressed?: boolean;
      pointerType?: string | null;
    } = {}
  ) {
    if (tooltipData == null) {
      // Hide tooltip if unable to locate
      hideTooltip();
      return;
    }

    const series = resolveSeries(tooltipData);

    tooltipState.x = point.x;
    tooltipState.y = point.y;
    tooltipState.data = tooltipData;
    // Unset `source` means this chart's own pointer drove it
    tooltipState.source = options.source ?? ctx.id;
    tooltipState.suppressed = options.suppressed ?? false;
    tooltipState.pointerType = options.pointerType ?? null;
    tooltipState.onChange?.();
    // Reverse series order for stacked charts to match visual stack order (bottom to top).
    // `ctx.isStacked` rather than the layout: an inferred stack that the marks declined draws
    // nothing stacked, so there's no visual order to match and the series read as declared.
    tooltipState.series = ctx.isStacked ? [...series].reverse() : series;
  }

  /** Distinguish the `show(e, data)` overload from `show({ point, value, data })` */
  function isPointerLike(value: unknown): value is PointerEvent | MouseEvent | TouchEvent {
    // Duck-typed rather than `instanceof Event` so events from another realm (ex. an iframe)
    // are still recognized
    return typeof (value as any)?.preventDefault === 'function';
  }

  function showFromEvent(e: PointerEvent | MouseEvent | TouchEvent, tooltipData?: any) {
    const containerNode = (e.target as Element).closest('.lc-root-container')!;
    const point = localPoint(e, containerNode);

    if (
      tooltipData == null && // mode !== 'manual' but support annotations
      isOutsidePlotArea(point)
    ) {
      // Ignore if within padding of chart
      hideTooltip();
      return;
    }

    // If tooltipData not provided already (voronoi, etc), attempt to find it
    tooltipData ??= findDataAtPoint(point);

    if (tooltipData && raiseTarget) {
      raise(e.target as Element);
    }

    applyTooltip(point, tooltipData, { pointerType: getPointerType(e) });
  }

  function getPointerType(e: PointerEvent | MouseEvent | TouchEvent) {
    if ('pointerType' in e && e.pointerType) return e.pointerType;
    return 'touches' in e ? 'touch' : 'mouse';
  }

  function showFromOptions({ point, value, data, source, suppressed }: TooltipShowOptions<TData>) {
    // Resolve *what* to show — an explicit data point, the nearest point to a domain value, or
    // whatever is found at `point` using the configured `mode`
    let tooltipData: any = data ?? (value ? findDatumByValue(ctx, value, { mode, findTooltipData }) : undefined); // prettier-ignore

    if (tooltipData == null && point) {
      if (isOutsidePlotArea(point)) {
        hideTooltip();
        return;
      }
      tooltipData = findDataAtPoint(point);
    }

    if (tooltipData == null) {
      hideTooltip();
      return;
    }

    // Resolve *where* to show it — the given point, else the data point's own position
    applyTooltip(point ?? dataCoords(ctx, tooltipData), tooltipData, { source, suppressed });
  }

  function showTooltip(
    optionsOrEvent: TooltipShowOptions<TData> | PointerEvent | MouseEvent | TouchEvent,
    eventData?: any
  ) {
    if (!canShow()) return;

    if (isPointerLike(optionsOrEvent)) {
      showFromEvent(optionsOrEvent, eventData);
    } else {
      showFromOptions(optionsOrEvent ?? {});
    }
  }

  function hideTooltip() {
    if (locked) {
      // Ignore (keep open) until unlocked
      hideWhenUnlocked = true;
      return;
    }

    tooltipState.isHoveringTooltipArea = false;

    // Wait an event loop tick in case `showTooltip` is called immediately on another element,
    // to allow tweening (ex. moving between bands/bars)
    // Additional hideDelay can be configured to extend this delay further
    hideTimeoutId = setTimeout(() => {
      if (locked) {
        // Locked since this hide was scheduled (ex. tap to pin on touch, where `pointerleave`
        // precedes `click`).  Clearing the data now would leave it locked with nothing to show,
        // and the root `onclick` (which needs data) could no longer unlock it.
        hideWhenUnlocked = true;
        return;
      }
      if (!tooltipState.isHoveringTooltipArea && !tooltipState.isHoveringTooltipContent) {
        tooltipState.data = null;
        // This chart cleared its own tooltip — attributing the clear to it is what lets a group
        // member publish the clear (and take ownership back) on the next interaction
        tooltipState.source = ctx.id;
        tooltipState.suppressed = false;
        tooltipState.onChange?.();
      }
    }, hideDelay);
  }

  const triggerPointerEvents = $derived(
    ['bisect-x', 'bisect-y', 'bisect-band', 'quadtree', 'quadtree-x', 'quadtree-y'].includes(mode)
  );

  /**
   * Whether a transform pointer gesture (drag or pinch) is in progress.  Pointer capture normally
   * retargets events to `TransformContext` mid-gesture, but events which arrive before capture is
   * established (ex. each new pointer of a pinch) would otherwise show/update the tooltip.
   */
  const isTransforming = $derived(
    ctx.transformState?.dragging === true || ctx.transformState?.pinching === true
  );

  $effect(() => {
    // Hide a tooltip shown before the gesture started (ex. first finger of a pinch)
    if (isTransforming) {
      hideTooltip();
    }
  });

  function onPointerEnter(e: PointerEvent | MouseEvent | TouchEvent) {
    if (isTransforming) return;

    tooltipState.isHoveringTooltipArea = true;
    if (triggerPointerEvents) {
      showTooltip(e);
    }
  }

  function onPointerMove(e: PointerEvent | MouseEvent | TouchEvent) {
    if (isTransforming) return;

    if (triggerPointerEvents) {
      showTooltip(e);
    }
  }

  function onPointerLeave(e: PointerEvent | MouseEvent | TouchEvent) {
    tooltipState.isHoveringTooltipArea = false;
    hideTooltip();
  }

  function onPointerCancel(e: PointerEvent | MouseEvent | TouchEvent) {
    // Fired when a touch is stolen for scrolling (ex. `pan-y` vertical scroll on mobile).
    // The browser dispatches `pointercancel` instead of `pointerleave`/`pointerup`, so
    // hide the tooltip here to avoid it persisting during/after the scroll.
    tooltipState.isHoveringTooltipArea = false;
    hideTooltip();
  }
</script>

<!--
  Sized to the whole plot area rather than `ctx.width` / `ctx.height`, which are one panel's box
  on a faceted chart — the pointer has to reach every panel.
-->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  style:top="{ctx.padding.top}px"
  style:left="{ctx.padding.left}px"
  style:width="{ctx.box.width}px"
  style:height="{ctx.box.height}px"
  style:--touch-action={touchEvents}
  class="lc-tooltip-context"
  class:debug={debug && triggerPointerEvents}
  onpointerenter={onPointerEnter}
  onpointermove={onPointerMove}
  onpointerleave={onPointerLeave}
  onpointercancel={onPointerCancel}
  onclick={(e) => {
    // Ignore clicks without data (triggered from Legend clicks, for example)
    if (triggerPointerEvents && tooltipState.data != null) {
      onclick(e, { data: tooltipState.data });
    }
  }}
  onkeydown={() => {}}
  bind:this={ref}
>
  <!-- Rendering slot within TooltipContext to allow pointer events to bubble up (ex. Brush) -->
  <div
    class="lc-tooltip-context-container"
    style:top="-{ctx.padding.top ?? 0}px"
    style:left="-{ctx.padding.left ?? 0}px"
    style:width="{ctx.containerWidth}px"
    style:height="{ctx.containerHeight}px"
  >
    {@render children?.({ state: tooltipState })}

    <!-- What finds the data for each mode, only loaded with a chart using it -->
    {#if mode === 'voronoi'}
      {#await import('./TooltipVoronoi.svelte') then { default: TooltipVoronoi }}
        <TooltipVoronoi
          x={xProp}
          y={yProp}
          {radius}
          {debug}
          {onclick}
          show={showTooltip}
          hide={hideTooltip}
        />
      {/await}
    {:else if mode === 'bounds' || isBandMode}
      {#await Rects ?? import('./TooltipRects.svelte').then((m) => m.default) then TooltipRects}
        <TooltipRects {mode} {debug} {onclick} show={showTooltip} hide={hideTooltip} />
      {/await}
    {:else if isQuadtreeMode(mode)}
      {#await import('./TooltipQuadtree.svelte') then { default: TooltipQuadtree }}
        <TooltipQuadtree bind:this={quadtree} {mode} x={xProp} y={yProp} {radius} {debug} />
      {/await}
    {/if}
  </div>
</div>

<style>
  @layer components {
    :where(.lc-tooltip-context-container) {
      position: absolute;
    }

    :where(.lc-tooltip-context) {
      position: absolute;
      touch-action: var(--touch-action);

      &.debug {
        outline: 1px solid var(--color-danger);
        background-color: color-mix(in oklab, var(--color-danger) 10%, transparent);
      }
    }
  }
</style>
