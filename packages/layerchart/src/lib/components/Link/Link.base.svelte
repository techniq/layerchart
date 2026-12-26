<script lang="ts" module>
  import type { Component } from 'svelte';
  import type { LinkProps } from './Link.shared.svelte.js';

  export type LinkBaseLayerComponents = {
    Path: Component<any>;
  };

  export type LinkBaseProps = LinkProps & LinkBaseLayerComponents;
</script>

<script lang="ts">
  import { curveBumpX, curveBumpY } from 'd3-shape';
  import {
    getLinkD3Path,
    getLinkPresetPath,
    getLinkRadialD3Path,
    getLinkRadialPresetPath,
    linkNodeEdges,
  } from '$lib/utils/linkUtils.js';
  import { getChartContext } from '$lib/contexts/chart.js';
  import { getGeoContext } from '$lib/contexts/geo.js';
  import { getMarkData } from '$lib/contexts/facet.js';
  import { getLayerIsometric } from '$lib/contexts/isometric.js';
  import { resolveDataProp, resolveGeoDataPair, type DataProp } from '$lib/utils/dataProp.js';
  import { accessor, type Accessor } from '$lib/utils/common.js';
  import { clsx } from 'clsx';
  import {
    createMotion,
    extractTweenConfig,
    type ResolvedMotion,
  } from '$lib/utils/motion.svelte.js';
  import { interpolatePath } from 'd3-interpolate-path';
  import { LINK_FALLBACK_COORDS, isAccessorAccessor } from './Link.shared.svelte.js';

  const ctx = getChartContext();
  const geo = getGeoContext();
  const markData = getMarkData();
  const layerIsometric = getLayerIsometric();

  let {
    Path,
    x1,
    y1,
    x2,
    y2,
    z1,
    z2,
    data,
    sankey = false,
    source: sourceProp,
    target: targetProp,
    x: xProp,
    y: yProp,
    orientation: orientationProp,
    nodeWidth,
    nodeHeight,
    curve: curveProp,
    type = 'd3',
    sweep: sweepProp,
    radius = 20,
    bend = 22.5,
    radial: radialProp,
    marker,
    markerStart,
    markerMid,
    markerEnd,
    motion,
    pathRef = $bindable(),
    pathData: pathDataProp,
    class: classProp,
    ...restProps
  }: LinkBaseProps = $props();

  const radial = $derived(radialProp ?? ctx.radial ?? false);

  const orientation = $derived.by(() => {
    if (orientationProp) return orientationProp;
    if (sankey) return 'horizontal';
    return 'vertical';
  });

  const curve = $derived.by(() => {
    if (curveProp) return curveProp;
    if (orientation === 'horizontal') return curveBumpX;
    return curveBumpY;
  });

  const sweep = $derived.by(() => {
    if (type === 'd3') return sweepProp ?? 'none';
    if (sweepProp && sweepProp !== 'none') return sweepProp;
    return orientation === 'vertical' ? 'horizontal-vertical' : 'vertical-horizontal';
  });

  const isArrayMode = $derived(
    isAccessorAccessor(x1) ||
      isAccessorAccessor(y1) ||
      isAccessorAccessor(x2) ||
      isAccessorAccessor(y2)
  );

  const isPixelMode = $derived(
    !isArrayMode &&
      (typeof x1 === 'number' ||
        typeof y1 === 'number' ||
        typeof x2 === 'number' ||
        typeof y2 === 'number')
  );

  const sourceAccessor = $derived.by(() => {
    if (sourceProp) return sourceProp;
    if (sankey) return (d: any) => ({ node: d.source, y: d.y0, isSource: true });
    return (d: any) => d.source;
  });

  const targetAccessor = $derived.by(() => {
    if (targetProp) return targetProp;
    if (sankey) return (d: any) => ({ node: d.target, y: d.y1, isSource: false });
    return (d: any) => d.target;
  });

  const xAccessor = $derived.by(() => {
    if (xProp) return accessor(xProp);
    if (sankey) return (d: any) => (d.isSource ? d.node.x1 : d.node.x0);
    if (radial) return (d: any) => d.x;
    return (d: any) => (orientation === 'horizontal' ? d.y : d.x);
  });

  const yAccessor = $derived.by(() => {
    if (yProp) return accessor(yProp);
    if (sankey) return (d: any) => d.y;
    if (radial) return (d: any) => d.y;
    return (d: any) => (orientation === 'horizontal' ? d.x : d.y);
  });

  /**
   * Where an end of row `d` is: its `x` / `y` through the chart's scales (on a map, longitude and
   * latitude through its projection), or numbers in pixels
   */
  function placeEnd(x: Accessor | undefined, y: Accessor | undefined, d: any) {
    const [px, py] =
      geo.projection && isAccessorAccessor(x) && isAccessorAccessor(y)
        ? resolveGeoDataPair(x as DataProp, y as DataProp, d, geo.projection)
        : [
            resolveDataProp(x as DataProp, d, ctx.xScale, 0),
            resolveDataProp(y as DataProp, d, ctx.yScale, 0),
          ];
    return { x: Number.isFinite(px) ? px : 0, y: Number.isFinite(py) ? py : 0 };
  }

  /**
   * A row's ends: by `x1` / `y1` (without `x2` / `y2`, the end is over the start, ex. a stem raised
   * by `z2`), else its `source` and `target` nodes
   */
  const resolveArrayCoords = (d: any) =>
    isArrayMode
      ? { source: placeEnd(x1, y1, d), target: placeEnd(x2 ?? x1, y2 ?? y1, d) }
      : nodeEnds(d);

  /**
   * A link's ends at its `source` and `target` nodes: their middles, or the edges facing each
   * other with `nodeWidth` / `nodeHeight`
   */
  function nodeEnds(link: any) {
    const source = nodeEnd(link, sourceAccessor);
    const target = nodeEnd(link, targetAccessor);
    if (radial || (nodeWidth == null && nodeHeight == null)) return { source, target };
    return linkNodeEdges(source, target, {
      orientation,
      nodeWidth,
      nodeHeight,
      sourceNode: nodeOf(link, sourceAccessor),
      targetNode: nodeOf(link, targetAccessor),
    });
  }

  /** The node an end accessor picks, unwrapping a `sankey` end's `node` */
  function nodeOf(link: any, end: (d: any) => any) {
    try {
      const node = end(link);
      return sankey && node && 'node' in node ? node.node : node;
    } catch {
      return undefined;
    }
  }

  /**
   * A link's `source` or `target` node (picked by `end`) where it is, at its `x` / `y` in pixels
   * (ex. a hierarchy's link, laid out by `Tree`)
   */
  function nodeEnd(link: any, end: (d: any) => any) {
    try {
      const node = end(link);
      if (node == null) return LINK_FALLBACK_COORDS;
      const xVal = xAccessor(node);
      const yVal = yAccessor(node);
      return { x: Number.isFinite(xVal) ? xVal : 0, y: Number.isFinite(yVal) ? yVal : 0 };
    } catch (e) {
      console.error('Error accessing link coordinates:', e, 'Data:', link);
      return LINK_FALLBACK_COORDS;
    }
  }

  /**
   * A link per row: rows placed by `x1` / `y1` accessors, or an array of links between `source` /
   * `target` nodes (one link isn't an array), rather than the one link `data` is
   */
  const isRowsMode = $derived(isArrayMode || (!isPixelMode && Array.isArray(data)));

  const singleCoords = $derived.by(() => {
    if (isPixelMode) {
      return {
        source: { x: typeof x1 === 'number' ? x1 : 0, y: typeof y1 === 'number' ? y1 : 0 },
        target: { x: typeof x2 === 'number' ? x2 : 100, y: typeof y2 === 'number' ? y2 : 100 },
      };
    }
    if (!data || isRowsMode) {
      return { source: LINK_FALLBACK_COORDS, target: LINK_FALLBACK_COORDS };
    }
    return nodeEnds(data);
  });

  /** Where raising an end one pixel moves it on the flat plot, when either end has a height */
  const lift = $derived(
    (z1 == null && z2 == null) || radial || !layerIsometric() ? null : ctx.isometricLift
  );

  /** `point` raised by the height `z` gives row `d`, in pixels */
  function raise(point: { x: number; y: number }, z: DataProp | undefined, d: any) {
    if (!lift || z == null) return point;
    const height = typeof z === 'number' ? z : resolveDataProp(z, d, ctx.zScale, 0);
    return { x: point.x + lift.x * height, y: point.y + lift.y * height };
  }

  function buildPath(source: { x: number; y: number }, target: { x: number; y: number }) {
    if (pathDataProp) return pathDataProp;
    if (radial) {
      return type === 'd3'
        ? getLinkRadialD3Path({ source, target, curve })
        : getLinkRadialPresetPath({ source, target, type, radius, bend });
    }
    if (type === 'd3') {
      return getLinkD3Path({ source, target, sweep, curve, orientation });
    }
    return getLinkPresetPath({ source, target, sweep, type, radius, bend });
  }

  /**
   * The path between `source` and `target` raised by their heights for row `d`: straight up when
   * one end is over the other (ex. a pin's stem), as there's no path across the floor between them
   */
  function linkPath(source: { x: number; y: number }, target: { x: number; y: number }, d: any) {
    const from = raise(source, z1, d);
    const to = raise(target, z2, d);
    const stem =
      !pathDataProp &&
      source.x === target.x &&
      source.y === target.y &&
      (from.x !== to.x || from.y !== to.y);
    return stem ? `M${from.x},${from.y}L${to.x},${to.y}` : buildPath(from, to);
  }

  const singlePathData = $derived(
    isRowsMode ? '' : linkPath(singleCoords.source, singleCoords.target, data)
  );

  const extractedTween = extractTweenConfig(motion);
  const tweenOptions: ResolvedMotion | undefined = extractedTween
    ? {
        type: extractedTween.type,
        options: { interpolate: interpolatePath, ...extractedTween.options },
      }
    : undefined;

  // Pass `tweenOptions` (possibly undefined) so `createMotion` takes its
  // fast-path passthrough when no tween is configured — avoids allocating
  // a MotionNone container + per-instance `$effect` that fires on every
  // x1/y1/x2/y2 change. Critical for force-simulation graphs which can
  // have hundreds of links updating on every tick.
  const motionPath = createMotion('', () => singlePathData, tweenOptions);

  // Stable getter handed to `<Path>` instead of `motionPath.current`.
  // Reading `motionPath.current` directly in the template would subscribe
  // *this* component's template to per-tick updates, forcing the entire
  // `<Path>` block to re-evaluate (and re-spread props) on every change.
  // By passing a function reference, the per-tick `current` read happens
  // inside `<Path>`'s own template — the parent stays stable.
  const getPathData = () => motionPath.current;

  const arrayRows = $derived(isArrayMode ? markData(data) : isRowsMode ? data : []);

  function resolvePerDatum<T>(value: T | ((d: any) => T) | undefined, d: any): T | undefined {
    return typeof value === 'function' ? (value as (d: any) => T)(d) : (value as T | undefined);
  }

  function resolveClass(d: any): string | undefined {
    return resolvePerDatum<string>(classProp as any, d);
  }

  const strokeProp = $derived((restProps as any).stroke);
  const fillProp = $derived((restProps as any).fill);
  const strokeWidthProp = $derived(
    (restProps as any)['stroke-width'] ?? (restProps as any).strokeWidth
  );
</script>

{#if isRowsMode}
  {#each arrayRows as d, i (i)}
    {const { source, target } = $derived(resolveArrayCoords(d))}
    {const resolvedStroke = $derived(
      resolvePerDatum(strokeProp, d) ?? (isArrayMode && ctx.config.c ? ctx.cGet(d) : undefined)
    )}
    <Path
      pathData={linkPath(source, target, d)}
      {marker}
      {markerStart}
      {markerMid}
      {markerEnd}
      {...restProps}
      stroke={resolvedStroke}
      fill={resolvePerDatum(fillProp, d)}
      stroke-width={resolvePerDatum(strokeWidthProp, d)}
      class={clsx('lc-link', resolveClass(d))}
    />
  {/each}
{:else}
  <Path
    pathData={getPathData}
    bind:pathRef
    {marker}
    {markerStart}
    {markerMid}
    {markerEnd}
    {...restProps}
    class={clsx('lc-link', typeof classProp === 'string' ? classProp : undefined)}
  />
{/if}
