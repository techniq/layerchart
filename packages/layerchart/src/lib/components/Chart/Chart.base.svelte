<script lang="ts" module>
  import type { Component } from 'svelte';
  import type { AnyScale } from '$lib/utils/scales.svelte.js';
  import type { ChartProps } from './Chart.shared.svelte.js';

  export type ChartBaseProps<
    T,
    XScale extends AnyScale = AnyScale,
    YScale extends AnyScale = AnyScale,
  > = ChartProps<T, XScale, YScale> & {
    /**
     * The `ChartChildren` component to render inside the chart. Per-layer
     * variants (`Chart.svg.svelte` etc.) inject the matching per-layer
     * `ChartChildren` so the underlying primitive imports are layer-specific.
     *
     * When undefined (used by `ChartCore`), the `children` snippet is rendered
     * directly without `ChartChildren` — skipping the `Axis` / `Grid` / `Rule` /
     * `Highlight` / `ChartClipPath` / `Layer` import chain.
     */
    ChartChildren?: Component<any>;
  };
</script>

<script
  lang="ts"
  generics="TData = any, XScale extends AnyScale = AnyScale, YScale extends AnyScale = AnyScale"
>
  import { tick, untrack } from 'svelte';
  import { setGeoContext } from '$lib/contexts/geo.js';
  import { getSettings } from '$lib/contexts/settings.js';
  import { setChartContext } from '$lib/contexts/chart.js';
  import { getChartGroup } from '$lib/contexts/group.js';
  import { ChartState } from '$lib/states/chart.svelte.js';
  import { connectToChartGroup } from '$lib/states/group.svelte.js';
  import type { ChartPropsWithoutHTML } from './Chart.shared.svelte.js';
  import type { TransformConstraint } from '$lib/states/transform.svelte.js';
  import { isScaleBand } from '$lib/utils/scales.svelte.js';
  import { getObjectOrNull } from '$lib/utils/common.js';
  import {
    type BrushDomainType,
    type BrushState,
    expandBandBrushDomain,
  } from '$lib/states/brush.svelte.js';

  import { nearViewport } from '$lib/attachments/nearViewport.js';

  import TooltipContext from '../tooltip/TooltipContext.svelte';
  import { isKeyboardNavigable } from '$lib/utils/tooltip.js';

  let {
    ChartChildren,
    ref: refProp = $bindable(),
    context: contextProp = $bindable(),
    ...props
  }: ChartBaseProps<TData, XScale, YScale> = $props();

  let {
    ssr = false,
    lazy: lazyProp,
    placeholder,
    pointerEvents = true,
    width,
    height,
    position = 'relative',
    children,
    geo,
    tooltipContext,
    keyboard,
    transform,
    onTransform,
    ondragend,
    ondragstart,
    brush,
    group,
    groupOptions,
    motion,
    debug = false,
    clip = false,
    onTooltipClick,
    class: className,
    ...restProps
  } = $derived(props);

  // Pass the `$props()` proxy directly — `props.X` reads stay reactive and
  // don't pay the cost of an `{...props}` spread (recursive `ownKeys` across
  // nested rest/spread proxies). Brush selections are supplied as getters so
  // the chart's domain calculation can layer them on top of `props.xDomain`
  // / `props.yDomain` at the read sites.
  const settings = getSettings();

  const chartState = new ChartState<TData, XScale, YScale>(
    props as ChartPropsWithoutHTML<TData, XScale, YScale>,
    settings
  );

  let ref = $state<HTMLElement>();
  $effect.pre(() => {
    refProp = ref;
    chartState.containerRef = ref;
  });

  // Update bindable
  contextProp = chartState;

  setChartContext(chartState);
  setGeoContext(chartState.geoState);

  // Join a chart group — an explicit `group` prop, else one provided by an ancestor `<ChartGroup>`
  const inheritedGroup = getChartGroup();
  const resolvedGroup = $derived(group ?? inheritedGroup);
  const groupSync = connectToChartGroup(
    chartState,
    () => resolvedGroup,
    () => groupOptions
  );

  /**
   * With `keyboard` the chart's name moves to the focusable plot area (`TooltipContext`), so it
   * isn't read twice — and a `div` with no role can't carry one anyway.
   */

  $effect(() => {
    settings.debug = debug;
  });

  // Resolve which projection properties the transform state applies to
  const resolvedApply = $derived.by(() => {
    if (transform?.mode !== 'projection')
      return { rotation: false, scale: false, translate: false };

    // Auto-detect globe projections from clipAngle (flat projections return 0, globes return > 0)
    let isGlobe = false;
    if (geo?.projection) {
      const proj = geo.projection();
      isGlobe = (proj.clipAngle?.() ?? 0) > 0;
    }

    const defaults = isGlobe
      ? { rotation: true, scale: true, translate: false }
      : { rotation: false, scale: true, translate: true };

    const result = { ...defaults, ...transform?.apply };
    if (transform?.apply?.rotation === true && transform?.apply?.translate == null) {
      result.translate = false;
    }
    if (transform?.apply?.translate === true && transform?.apply?.rotation == null) {
      result.rotation = false;
    }

    return result;
  });

  $effect.pre(() => {
    if (chartState.geoState) {
      chartState.geoState.transformApply = resolvedApply;
    }
  });

  /**
   * Where a `projection` transform starts: the projection as its props place it — fitted, and with
   * any `scale` / `translate` — so the chart doesn't jump once `TransformContext` loads
   */
  const initialTransform = $derived.by(() => {
    if (transform?.mode !== 'projection' || !(resolvedApply.translate || resolvedApply.scale)) {
      return undefined;
    }
    const projection = chartState.geoState.untransformedProjection;
    if (!projection) return undefined;
    const t = projection.translate();
    return { translate: { x: t[0], y: t[1] }, scale: projection.scale() };
  });

  /**
   * The zoom a chart opens at, read once `TransformContext` is here to take it.
   *
   * Deliberately untracked: `_initialTransform` follows the chart's width, and `TransformContext`
   * resets whenever its initial values change — so tracking it would snap a panned chart back to
   * where it started on the next resize.  Reading it at this point picks up the laid-out width.
   */
  const initialZoom = $derived.by(() => {
    if (!TransformContext) return undefined;
    return untrack(() => chartState._initialTransform);
  });

  /** The view the transform turns from (the view's angles, eased), or `null` */
  const isometricView = $derived.by(() => {
    if (!chartState.viewTransform) return null;
    const { rotate, tilt } = chartState.viewAngles;
    return { x: rotate, y: tilt };
  });

  /**
   * `x` is the turn and `y` the tilt, in degrees.  Dragging right spins the floor with the pointer
   * across its front edge; dragging up tips it towards edge on.
   */
  function processIsometricRotate(x: number, y: number, deltaX: number, deltaY: number) {
    if (!chartState.isometric) {
      // A 3D view (`perspective`) turns as orbit controls do: across, about its vertical axis
      // (a globe about its poles), and down, tipping it.  As fast as its layer says (ex. on a
      // globe, so its middle keeps pace with the pointer), else a full circle the chart's height
      const perPixel = chartState._viewTurnRate ?? 360 / Math.max(chartState.containerHeight, 1);
      return { x: x - deltaX * perPixel, y: y - deltaY * perPixel };
    }
    return { x: x - deltaX / 2, y: y - deltaY * 0.3 };
  }

  /**
   * How far a drag turns the view: the transform's rotation extents (by default, no further than
   * edge on, as charts read from above the floor), within what the view can show.  An isometric
   * floor stops short of edge on; a 3D view turns on round to look from beneath (ex. a globe's
   * south pole).
   */
  const resolvedRotationExtent = $derived.by((): [[number, number], [number, number]] => {
    const [[rotate0, tilt0], [rotate1, tilt1]] = turnExtent([
      [-Infinity, 0],
      [Infinity, 90],
    ]);
    return [
      [rotate0, Math.max(0, tilt0)],
      [rotate1, Math.min(chartState.isometric ? 89 : 180, tilt1)],
    ];
  });

  /**
   * The transform's `rotationExtent`, with `rotateExtent` / `tiltExtent` over it, and `fallback`
   * for what none of them give
   */
  function turnExtent(
    fallback: [[number, number], [number, number]]
  ): [[number, number], [number, number]] {
    const [[minRotate, minTilt], [maxRotate, maxTilt]] = transform?.rotationExtent ?? fallback;
    const [rotate0, rotate1] = transform?.rotateExtent ?? [minRotate, maxRotate];
    const [tilt0, tilt1] = transform?.tiltExtent ?? [minTilt, maxTilt];
    return [
      [rotate0, tilt0],
      [rotate1, tilt1],
    ];
  }

  /** An `isometric` view turns about what's in the middle of the plot, wherever it's panned to */
  const pivotRotate = $derived(
    chartState.isometric
      ? (
          from: { x: number; y: number },
          to: { x: number; y: number },
          translate: { x: number; y: number },
          scale: number
        ) => chartState.isometricPivot(from, to, translate, scale)
      : undefined
  );

  /**
   * Where the transform starts — a fitted projection, or the domain a chart opens zoomed to.  The
   * two are exclusive: one is `mode: 'projection'`, the other `mode: 'domain'`.
   */
  const resolvedInitialTransform = $derived(
    transform?.mode === 'projection'
      ? {
          // A globe the transform turns starts at its `rotate`, rather than snapping from it to
          // `[0, 0]` once `TransformContext` loads — translate is its yaw and pitch
          translate: resolvedApply.translate
            ? initialTransform?.translate
            : resolvedApply.rotation && geo?.rotate
              ? { x: geo.rotate.yaw, y: geo.rotate.pitch }
              : undefined,
          scale: resolvedApply.scale ? initialTransform?.scale : undefined,
        }
      : { translate: initialZoom?.translate, scale: initialZoom?.scale }
  );

  const processTranslate = $derived.by(() => {
    if (resolvedApply.rotation && chartState.geoState?.projection) {
      return (x: number, y: number, deltaX: number, deltaY: number) => {
        const projectionScale = chartState.geoState.projection!.scale() ?? 0;
        const sensitivity = 75;
        return {
          x: x + deltaX * (sensitivity / projectionScale),
          y: y + deltaY * (sensitivity / projectionScale) * -1,
        };
      };
    }
    return undefined;
  });

  const domainExtentConstrain = $derived.by(() => {
    const de = transform?.domainExtent;
    if (!de) return undefined;

    return (t: { scale: number; translate: { x: number; y: number } }) => {
      let { scale, translate } = t;

      const resolveValue = (
        val: number | Date | 'data' | undefined,
        baseDomainValue: unknown
      ): number | undefined => {
        if (val === undefined) return undefined;
        if (val === 'data') {
          if (baseDomainValue instanceof Date) return baseDomainValue.getTime();
          return baseDomainValue as number;
        }
        if (val instanceof Date) return val.getTime();
        return val;
      };

      const constrainAxis = (
        axisTranslate: number,
        axisScale: number,
        dimension: number,
        baseDomain: number[],
        extent:
          | { min?: number | Date | 'data'; max?: number | Date | 'data'; minRange?: number }
          | undefined
      ): number => {
        if (!extent || baseDomain.length < 2 || dimension <= 0) return axisTranslate;

        const d0 = baseDomain[0] as unknown;
        const d1 = baseDomain[1] as unknown;

        if (typeof d0 === 'string') return axisTranslate;
        const isDate = d0 instanceof Date;
        const rawD0 = isDate ? (d0 as Date).getTime() : (d0 as number);
        const rawD1 = isDate ? (d1 as Date).getTime() : (d1 as number);
        const range = Math.abs(rawD1 - rawD0);
        if (!isFinite(range) || range === 0) return axisTranslate;

        const reversed = rawD0 > rawD1;
        const normTranslate = reversed
          ? dimension * axisScale - axisTranslate - dimension
          : axisTranslate;
        const numMin = Math.min(rawD0, rawD1);

        const rawMinVal = resolveValue(extent.min, baseDomain[0]);
        const rawMaxVal = resolveValue(extent.max, baseDomain[1]);
        const minVal =
          rawMinVal != null && rawMaxVal != null ? Math.min(rawMinVal, rawMaxVal) : rawMinVal;
        const maxVal =
          rawMinVal != null && rawMaxVal != null ? Math.max(rawMinVal, rawMaxVal) : rawMaxVal;

        const f0 = -normTranslate / axisScale / dimension;
        const f1 = (dimension - normTranslate) / axisScale / dimension;
        let visMin = numMin + f0 * range;
        let visMax = numMin + f1 * range;
        const visRange = visMax - visMin;

        if (extent.minRange != null && visRange < extent.minRange) {
          const center = (visMin + visMax) / 2;
          visMin = center - extent.minRange / 2;
          visMax = center + extent.minRange / 2;
        }

        if (minVal != null && visMin < minVal) {
          visMin = minVal;
          visMax =
            visMin +
            (extent.minRange != null && visRange < extent.minRange ? extent.minRange : visRange);
        }
        if (maxVal != null && visMax > maxVal) {
          visMax = maxVal;
          visMin =
            visMax -
            (extent.minRange != null && visRange < extent.minRange ? extent.minRange : visRange);
          if (minVal != null && visMin < minVal) visMin = minVal;
        }

        const newF0 = (visMin - numMin) / range;
        const result = -newF0 * axisScale * dimension;
        return reversed ? dimension * axisScale - result - dimension : result;
      };

      const transformAxis = transform?.axis ?? 'both';

      if (de.x && (transformAxis === 'x' || transformAxis === 'both') && chartState.width > 0) {
        if (de.x.minRange != null && chartState._baseXDomain.length >= 2) {
          const d0 = chartState._baseXDomain[0] as unknown;
          const d1 = chartState._baseXDomain[1] as unknown;
          const isDate = d0 instanceof Date;
          const numD0 = isDate ? (d0 as Date).getTime() : (d0 as number);
          const numD1 = isDate ? (d1 as Date).getTime() : (d1 as number);
          const fullRange = Math.abs(numD1 - numD0);
          if (fullRange > 0) {
            const maxScale = fullRange / de.x.minRange;
            scale = Math.min(scale, maxScale);
          }
        }
        translate = {
          ...translate,
          x: constrainAxis(translate.x, scale, chartState.width, chartState._baseXDomain, de.x),
        };
      }

      if (de.y && (transformAxis === 'y' || transformAxis === 'both') && chartState.height > 0) {
        if (de.y.minRange != null && chartState._baseYDomain.length >= 2) {
          const d0 = chartState._baseYDomain[0] as unknown;
          const d1 = chartState._baseYDomain[1] as unknown;
          const isDate = d0 instanceof Date;
          const numD0 = isDate ? (d0 as Date).getTime() : (d0 as number);
          const numD1 = isDate ? (d1 as Date).getTime() : (d1 as number);
          const fullRange = Math.abs(numD1 - numD0);
          if (fullRange > 0) {
            const maxScale = fullRange / de.y.minRange;
            scale = Math.min(scale, maxScale);
          }
        }
        translate = {
          ...translate,
          y: constrainAxis(translate.y, scale, chartState.height, chartState._baseYDomain, de.y),
        };
      }

      return { scale, translate };
    };
  });

  const isBandDomainTransform = $derived(
    transform?.mode === 'domain' &&
      (((transform.axis ?? 'both') !== 'y' && isScaleBand(chartState._xScaleProp)) ||
        ((transform.axis ?? 'both') !== 'x' && isScaleBand(chartState._yScaleProp)))
  );

  const resolvedScaleExtent = $derived.by(() => {
    if (transform?.mode === 'projection' && transform?.scaleExtent && initialTransform) {
      const baseScale = initialTransform.scale;
      return [transform.scaleExtent[0] * baseScale, transform.scaleExtent[1] * baseScale] as [
        number,
        number,
      ];
    }
    if (!isBandDomainTransform) return transform?.scaleExtent;
    const userExtent = transform?.scaleExtent;
    return [Math.max(1, userExtent?.[0] ?? 1), userExtent?.[1] ?? Infinity] as [number, number];
  });

  const resolvedTranslateExtent = $derived.by(() => {
    if (transform?.mode === 'projection' && resolvedApply.rotation) {
      // A globe's translate is its yaw and pitch, so its turn's extents bound it too
      if (!transform.rotationExtent && !transform.rotateExtent && !transform.tiltExtent) {
        return transform.translateExtent;
      }
      const [[x0, y0], [x1, y1]] = transform.translateExtent ?? [
        [-Infinity, -Infinity],
        [Infinity, Infinity],
      ];
      const [[yaw0, pitch0], [yaw1, pitch1]] = turnExtent([
        [-Infinity, -Infinity],
        [Infinity, Infinity],
      ]);
      return [
        [Math.max(x0, yaw0), Math.max(y0, pitch0)],
        [Math.min(x1, yaw1), Math.min(y1, pitch1)],
      ] as [[number, number], [number, number]];
    }
    if (transform?.mode === 'projection' && transform?.translateExtent) {
      return undefined;
    }
    return transform?.translateExtent;
  });

  const projectionTranslateConstrain = $derived.by(() => {
    if (
      transform?.mode !== 'projection' ||
      !transform?.translateExtent ||
      !initialTransform ||
      resolvedApply.rotation
    ) {
      return undefined;
    }

    const baseScale = initialTransform.scale;
    const baseTranslate = initialTransform.translate;
    const [[x0, y0], [x1, y1]] = transform.translateExtent;

    return (t: { scale: number; translate: { x: number; y: number } }) => {
      let { scale, translate } = t;
      const k = scale / baseScale;

      translate = {
        x: Math.max(baseTranslate.x + x0 * k, Math.min(baseTranslate.x + x1 * k, translate.x)),
        y: Math.max(baseTranslate.y + y0 * k, Math.min(baseTranslate.y + y1 * k, translate.y)),
      };

      return { scale, translate };
    };
  });

  const bandScaleConstrain = $derived.by(() => {
    if (!isBandDomainTransform) return undefined;
    const xIsBand = (transform!.axis ?? 'both') !== 'y' && isScaleBand(chartState._xScaleProp);
    const yIsBand = (transform!.axis ?? 'both') !== 'x' && isScaleBand(chartState._yScaleProp);

    return (t: { scale: number; translate: { x: number; y: number } }) => {
      let { scale, translate } = t;
      let tx = translate.x;
      let ty = translate.y;
      if (xIsBand) {
        tx = Math.max(chartState.width * (1 - scale), Math.min(0, tx));
      }
      if (yIsBand) {
        ty = Math.max(chartState.height * (1 - scale), Math.min(0, ty));
      }
      return { scale, translate: { x: tx, y: ty } };
    };
  });

  const composedConstrain = $derived.by(() => {
    const userConstrain = transform?.constrain;
    const constrains = [
      bandScaleConstrain,
      domainExtentConstrain,
      projectionTranslateConstrain,
      userConstrain,
    ].filter(Boolean) as Array<(t: TransformConstraint) => TransformConstraint>;
    if (constrains.length === 0) return undefined;
    if (constrains.length === 1) return constrains[0];
    // Each passes on what it doesn't constrain (ex. a drag's `rotation`)
    return (t: TransformConstraint) => constrains.reduce((acc, fn) => ({ ...acc, ...fn(acc) }), t);
  });

  const enhancedBrushProps = $derived.by(() => {
    if (!brush) return { disabled: true };
    const userProps = typeof brush === 'object' ? brush : {};

    const userOnChange = userProps.onChange;
    const userOnBrushEnd = userProps.onBrushEnd;
    const zoomOnBrush = 'zoomOnBrush' in userProps ? userProps.zoomOnBrush : false;
    // Brush-to-zoom consumes the selection (it becomes the domain) and resets it afterwards.
    // Sharing must not opt a plain brush into that — it would wipe the selection on release.
    const zoomsOnBrush = transform?.mode === 'domain' || zoomOnBrush;
    const sharesBrush = resolvedGroup?.brushOptions != null;
    if (!zoomsOnBrush && !sharesBrush) return userProps;

    return {
      ...userProps,
      // Publish live so followers track the drag, not just its result
      onChange: (e: { brush: BrushState }) => {
        groupSync.publishBrush(e.brush);
        userOnChange?.(e);
      },
      onBrushEnd: (e: { brush: BrushState }) => {
        if (!zoomsOnBrush) {
          // Nothing to publish — the gesture reports every change through `onChange`, clearing
          // on a click included
          userOnBrushEnd?.(e);
          return;
        }

        if (e.brush.active) {
          if (transform?.mode === 'domain') {
            chartState.zoomToBrush(e.brush, userProps.axis ?? 'x');
          } else if (zoomOnBrush) {
            const axis = userProps.axis ?? 'x';
            if (axis === 'x' || axis === 'both') {
              chartState.brushXDomain = expandBandBrushDomain(e.brush.x, chartState._baseXDomain);
            }
            if (axis === 'y' || axis === 'both') {
              chartState.brushYDomain = expandBandBrushDomain(e.brush.y, chartState._baseYDomain);
            }
            groupSync.publishDomain(chartState.brushXDomain, chartState.brushYDomain);
          }
          userOnBrushEnd?.(e);
          e.brush.reset();
        } else {
          if (transform?.mode === 'domain') {
            chartState.transform.reset();
          } else if (zoomOnBrush) {
            chartState.brushXDomain = undefined;
            chartState.brushYDomain = undefined;
            groupSync.publishDomain(undefined, undefined);
          }
          userOnBrushEnd?.(e);
        }

        // the selection was just reset above, so this publishes the cleared state
        groupSync.publishBrush(e.brush);
      },
    };
  });

  // Lazy-load interaction contexts into state rather than nested `{#await import()}`
  // blocks in the template.  Nested awaits (and awaits that render a shared snippet
  // across their pending/then branches) fail to resolve under Svelte's experimental
  // `async` compiler mode, leaving the chart blank when `brush` and `transform` are
  // combined.  Loading via `$effect` + `{#if}` sidesteps `{#await}` entirely.  An
  // `$effect` (not `$derived.by`) is used deliberately: awaiting an `import()` inside
  // a `$derived` would require consumers to compile with `experimental.async`.
  let TransformContext = $state<typeof import('../TransformContext.svelte').default>();
  let BrushContext = $state<typeof import('../BrushContext.svelte').default>();

  const lazy = $derived(lazyProp ?? settings.lazy);
  /**
   * Whether the subtree may be built.  Latched — once a lazy chart has been near the viewport it
   * stays built, so scrolling back past it doesn't tear down and rebuild its marks.
   */
  let activated = $state(untrack(() => !lazy));
  const active = $derived(!lazy || activated);

  /**
   * Builds a lazy chart once its container nears the viewport.
   *
   * Measures the element it's handed rather than leaving that to the measure effect below: under
   * `experimental.async` before Svelte 5.58.1, an activation that lands while another batch is
   * pending (ex. an `await` elsewhere on the page) reads `ref` as it was before that batch,
   * `undefined`, and the chart would never build.
   */
  /**
   * With `keyboard`, a lazy chart that isn't built yet has no plot area to focus, so its container
   * stands in as the tab stop — keeping the chart in the tab order — until it is built.
   */
  const keyboardStandIn = $derived(!!keyboard && !active && isKeyboardNavigable(chartState));

  /**
   * The chart's name sits on whichever element is the tab stop: the plot area (`TooltipContext`)
   * once built, so it isn't read twice — and a `div` with no role can't carry one anyway.
   */
  const rootAriaLabel = $derived.by(() => {
    if (keyboardStandIn) return restProps['aria-label'] ?? 'Chart';
    return keyboard ? undefined : restProps['aria-label'];
  });

  /** Build the chart, then hand focus on to its plot area, as tabbing to a built chart would */
  async function onStandInFocus(e: FocusEvent & { currentTarget: HTMLDivElement }) {
    restProps.onfocus?.(e);
    if (!ref) return;
    const node = ref;
    activate(node);
    await tick();
    node.querySelector<HTMLElement>('.lc-tooltip-context[tabindex]')?.focus();
  }

  function activate(node: HTMLElement) {
    if (needsMeasure) {
      chartState._containerWidth = node.clientWidth;
      chartState._containerHeight = node.clientHeight;
      chartState.isMeasured = true;
    }
    activated = true;
  }

  $effect(() => {
    if (transform && active && !TransformContext) {
      import('../TransformContext.svelte').then((m) => (TransformContext = m.default));
    }
  });
  $effect(() => {
    if (brush && active && !BrushContext) {
      import('../BrushContext.svelte').then((m) => (BrushContext = m.default));
    }
  });

  /**
   * Explicit dimensions are already the real ones, and the server has nothing to measure — only an
   * auto-sized chart in the browser has to wait.
   */
  const needsMeasure = $derived(typeof window !== 'undefined' && (width == null || height == null));

  /**
   * Measure the container before the subtree is built, rather than letting marks construct against
   * the placeholder and correcting them afterwards.
   *
   * `bind:clientWidth` below keeps the size current, but it reports through a `ResizeObserver` that
   * lands after this flush — too late for marks that capture the scales as they are constructed.
   * Reading the element here costs one layout per chart and gets them the real numbers first time.
   */
  $effect(() => {
    if (!needsMeasure || !active || !ref) return;
    chartState._containerWidth = ref.clientWidth;
    chartState._containerHeight = ref.clientHeight;
    chartState.isMeasured = true;
  });
</script>

{#if ssr === true || typeof window !== 'undefined'}
  <!--
    The container is the tab stop only while it stands in for a lazy chart's plot area.  `role` is
    conditional, which the checker can't follow, so it reads the `tabindex` as being on a
    non-interactive element.
  -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    bind:this={ref}
    {@attach lazy && !activated ? nearViewport(activate, lazy === true ? undefined : lazy) : null}
    style:position
    style:top={position === 'absolute' ? 0 : null}
    style:right={position === 'absolute' ? 0 : null}
    style:bottom={position === 'absolute' ? 0 : null}
    style:left={position === 'absolute' ? 0 : null}
    style:pointer-events={pointerEvents === false ? 'none' : null}
    style:overflow={clip ? 'hidden' : null}
    style:width={width ? `${width}px` : '100%'}
    style:height={height ? `${height}px` : '100%'}
    bind:clientWidth={chartState._containerWidth}
    bind:clientHeight={chartState._containerHeight}
    class={['lc-root-container', className]}
    {...restProps}
    aria-label={rootAriaLabel}
    tabindex={keyboardStandIn ? 0 : restProps.tabindex}
    role={keyboardStandIn ? 'application' : restProps.role}
    aria-roledescription={keyboardStandIn ? 'chart' : restProps['aria-roledescription']}
    onfocus={keyboardStandIn ? onStandInFocus : restProps.onfocus}
  >
    {#if active && (!needsMeasure || chartState.isMeasured)}
      {#if transform && TransformContext}
        <!-- Lazy-load TransformContext only when transform is enabled -->
        {@const {
          domainExtent: _de,
          constrain: _uc,
          apply: _apply,
          scaleExtent: _se,
          translateExtent: _te,
          rotationExtent: _re,
          rotateExtent: _rte,
          tiltExtent: _tie,
          ...transformProps
        } = transform}
        <!-- svelte-ignore ownership_invalid_binding -->
        <TransformContext
          bind:state={chartState.transformState}
          mode={transform.mode ?? 'none'}
          initialTranslate={resolvedInitialTransform.translate}
          initialScale={resolvedInitialTransform.scale}
          initialRotation={isometricView}
          processRotate={processIsometricRotate}
          {pivotRotate}
          {processTranslate}
          {...transformProps}
          scaleExtent={resolvedScaleExtent}
          translateExtent={resolvedTranslateExtent}
          rotationExtent={resolvedRotationExtent}
          constrain={composedConstrain}
          disablePointer={brush === true ||
            (typeof brush === 'object' && !brush.disabled) ||
            transform.disablePointer}
          {ondragstart}
          {onTransform}
          {ondragend}
        >
          {@render inner()}
        </TransformContext>
      {:else}
        {@render inner()}
      {/if}
    {:else}
      {@render placeholder?.()}
    {/if}
  </div>
{/if}

{#snippet body()}
  {#if ChartChildren}
    <ChartChildren {children} {tooltipContext} {...restProps} />
  {:else}
    {@render children?.({ context: chartState })}
  {/if}
{/snippet}

{#snippet inner()}
  {#if brush && BrushContext}
    <!-- svelte-ignore ownership_invalid_binding -->
    <BrushContext {...enhancedBrushProps} bind:state={chartState.brushState}>
      <!-- svelte-ignore ownership_invalid_binding -->
      <TooltipContext
        onclick={onTooltipClick}
        {keyboard}
        {...getObjectOrNull(tooltipContext)}
        bind:state={chartState.tooltipState}
      >
        {@render body()}
      </TooltipContext>
    </BrushContext>
  {:else}
    <!-- svelte-ignore ownership_invalid_binding -->
    <TooltipContext
      onclick={onTooltipClick}
      {keyboard}
      {...getObjectOrNull(tooltipContext)}
      bind:state={chartState.tooltipState}
    >
      {@render body()}
    </TooltipContext>
  {/if}
{/snippet}

<style>
  .lc-root-container,
  .lc-root-container :global(*) {
    box-sizing: border-box;
  }

  /*
   * Treat the chart as an interactive widget rather than selectable text: dragging to brush,
   * pan, or zoom should never select axis labels or surrounding page content. Text selection
   * anchors at the pointerdown target, so disabling it on the root (it inherits to descendants)
   * stops any in-chart gesture from starting a selection.
   *
   * Overridable via the `--lc-user-select` custom property — set it to `text` (on the chart, an
   * ancestor, or a subtree) to re-enable selection where needed. Individual selectable regions
   * can also just set `user-select: text` on themselves (it overrides the inherited value).
   */
  .lc-root-container {
    -webkit-user-select: var(--lc-user-select, none);
    user-select: var(--lc-user-select, none);
  }
</style>
