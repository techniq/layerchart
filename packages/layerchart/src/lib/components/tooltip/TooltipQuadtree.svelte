<!--
  @component
  Finds the data for `TooltipContext`'s `quadtree` modes, by the nearest point to the pointer
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { max } from 'd3-array';
  import { quadtree as d3Quadtree, type Quadtree } from 'd3-quadtree';

  import { getChartContext } from '$lib/contexts/chart.js';
  import { getGeoContext } from '$lib/contexts/geo.js';
  import type { Facet } from '$lib/states/facet.svelte.js';
  import { accessor } from '$lib/utils/common.js';
  import { applyMatrix } from '$lib/utils/isometric.js';
  import { isScaleLinear, scaleInvert, type AnyScale } from '$lib/utils/scales.svelte.js';
  import { panelData } from '$lib/utils/tooltip.js';
  import type { TooltipContextProps, TooltipMode } from './TooltipContext.svelte';

  const ctx = getChartContext<any>();
  const geo = getGeoContext();

  let {
    mode,
    x: xProp,
    y: yProp,
    radius,
    debug,
  }: {
    mode: TooltipMode;
    x: TooltipContextProps['x'];
    y: TooltipContextProps['y'];
    radius: number;
    debug: boolean;
  } = $props();

  /**
   * The row nearest a container-relative point, and where that is within the panel it lands in
   * (`undefined` in the gap between panels)
   */
  export function find(
    point: { x: number; y: number },
    hit: { panel: Facet; x: number; y: number } | undefined
  ) {
    // Points raised by `z` can float off the floor, so search every panel rather than the one
    // under the pointer
    if (mode === 'quadtree' && ctx.isometricMatrix && ctx.props.z != null) {
      return findNearestDrawn(point);
    }
    if (!hit) return undefined;

    // A 2D search on an `isometric` chart looks where the points are drawn on the floor
    const { panel } = hit;
    const isometric = mode === 'quadtree' ? ctx.isometricMatrix : null;
    const q = isometric ? applyMatrix(isometric, { x: hit.x + panel.x, y: hit.y + panel.y }) : hit;

    // One tree per panel — panels share the scales, so their points would otherwise
    // occupy the same coordinates and the nearest could come from any of them
    const at = isometric ? { ...q, r: radius } : inTree(q, radius);
    return quadtrees.get(panel.key)?.find(at.x, at.y, at.r);
  }

  /** The point drawn nearest a container-relative pixel coordinate, across every panel */
  function findNearestDrawn(point: { x: number; y: number }) {
    // The trees hold where points are drawn before the layers' pan / zoom — undo just that
    let x = point.x - ctx.padding.left;
    let y = point.y - ctx.padding.top;
    if (ctx.transform.mode === 'canvas') {
      x = (x - ctx.transform.translate.x) / ctx.transform.scale;
      y = (y - ctx.transform.translate.y) / ctx.transform.scale;
    }

    const at = inTree({ x, y }, radius);
    ({ x, y } = at);

    let nearest: any;
    let nearestDistance = Infinity;
    for (const tree of quadtrees.values()) {
      const found = tree.find(x, y, at.r);
      if (found === undefined) continue;
      const distance = Math.hypot(tree.x()(found) - x, tree.y()(found) - y);
      if (distance < nearestDistance) {
        nearest = found;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  const xAccessorOverride = $derived(xProp != null ? accessor(xProp) : undefined);
  const yAccessorOverride = $derived(yProp != null ? accessor(yProp) : undefined);

  let quadtrees = $state.raw<Map<string, Quadtree<[number, number]>>>(new Map());
  /**
   * The scales the trees were built through, while a `domain` pan or zoom moves past them: linear
   * scales, whose pixels a pan or zoom only scales and shifts, so a pointer maps back into where
   * the trees hold the points until they're built again
   */
  let treeScales = $state.raw<{ x: AnyScale; y: AnyScale } | null>(null);
  /** Everything else the trees were built from: they're built again at once when any changes */
  let treeInputs: unknown[] | null = null;

  /** How much a scale's pixels have grown since `built`, over its current domain */
  function zoomSince(built: AnyScale, current: AnyScale) {
    const [d0, d1] = current.domain();
    const k = (Number(built(d1)) - Number(built(d0))) / (Number(current(d1)) - Number(current(d0)));
    return Math.abs(k);
  }

  /**
   * `point` and `radius` where the trees hold them: through the scales they were built with,
   * when the domain has moved on since
   */
  function inTree(point: { x: number; y: number }, r: number) {
    const built = treeScales;
    if (!built || (built.x === ctx.xScale && built.y === ctx.yScale)) return { ...point, r };
    const x = mode === 'quadtree-y' ? point.x : Number(built.x(scaleInvert(ctx.xScale, point.x)));
    const y = mode === 'quadtree-x' ? point.y : Number(built.y(scaleInvert(ctx.yScale, point.y)));
    // Distances scale as the zoom does
    const [scale, current] = mode === 'quadtree-y' ? [built.y, ctx.yScale] : [built.x, ctx.xScale];
    const k = zoomSince(scale, current);
    return { x, y, r: r * (Number.isFinite(k) ? k : 1) };
  }

  $effect(() => {
    // Turning the view moves every point; like the hit canvas, wait for the drag to end (no one
    // can hover meanwhile) rather than rebuilding every frame
    if (ctx.viewTransform && ctx.transform.dragging) return;

    // Touch the dependencies the quadtree is built from so the effect re-runs
    // on changes (mode, accessors, scales, data, projection).
    const m = mode;
    const xAcc = xAccessorOverride;
    const yAcc = yAccessorOverride;
    const xScale = ctx.xScale;
    const yScale = ctx.yScale;
    const xGet = ctx.xGet;
    const yGet = ctx.yGet;
    const xAccCtx = ctx.x;
    const yAccCtx = ctx.y;
    const projection = geo.projection;
    // Only a 2D search measures across the floor — `quadtree-x` / `-y` are along a data axis
    const isometric = m === 'quadtree' ? ctx.isometricMatrix : null;
    // Points raised off the floor by `z` are found where they float
    const lift = isometric && ctx.props.z != null ? ctx.isometricLift : null;
    const panels = ctx.facet.panels.map((panel) => [panel, panelData(ctx, panel)] as const);
    const inputs = [m, xAcc, yAcc, xAccCtx, yAccCtx, projection, isometric, lift, ...panels.flat()];

    const flatX = (d: any) => {
      if (m === 'quadtree-y') return 0;
      if (xAcc) {
        const scaled = xScale(xAcc(d));
        return typeof scaled === 'number' ? scaled : 0;
      }
      if (projection) {
        const lat = xAccCtx(d);
        const long = yAccCtx(d);
        const geoValue = projection([lat, long]) ?? [0, 0];
        return geoValue[0];
      }
      const value = xGet(d);
      if (Array.isArray(value)) {
        // `x` accessor with multiple properties (ex. `x={['start', 'end']})`).
        // Default to the max (typically the "target"/"end" endpoint); override
        // via the `x` prop for explicit control.
        return max(value);
      }
      return value;
    };

    const flatY = (d: any) => {
      if (m === 'quadtree-x') return 0;
      if (yAcc) {
        const scaled = yScale(yAcc(d));
        return typeof scaled === 'number' ? scaled : 0;
      }
      if (projection) {
        const lat = xAccCtx(d);
        const long = yAccCtx(d);
        const geoValue = projection([lat, long]) ?? [0, 0];
        return geoValue[1];
      }
      const value = yGet(d);
      if (Array.isArray(value)) {
        // `y` accessor with multiple properties — default to max endpoint.
        return max(value);
      }
      return value;
    };

    let cancelled = false;
    // Panning and zooming a linear domain moves every point many times a second.  Build once it
    // rests rather than for every step, looking up through the scales the trees were built with
    // meanwhile (see `inTree`).
    const remappable =
      ctx.props.transform?.mode === 'domain' &&
      !isometric &&
      !projection &&
      isScaleLinear(xScale) &&
      isScaleLinear(yScale);
    // Only while nothing but the scales has changed (new data or accessors are built at once), and
    // both axes have zoomed alike: unevenly, nearest in the trees' space isn't nearest on screen
    const built = untrack(() => treeScales);
    const unchanged =
      treeInputs?.length === inputs.length && inputs.every((input, i) => input === treeInputs![i]);
    const even =
      m !== 'quadtree' ||
      (built != null &&
        Math.abs(zoomSince(built.x, xScale) - zoomSince(built.y, yScale)) <=
          1e-6 * zoomSince(built.x, xScale));
    const settle = remappable && unchanged && even && untrack(() => quadtrees.size) ? 150 : 0;
    const run = () => {
      if (cancelled) return;
      const build = (flatData: any[], panel: Facet) => {
        const tree = d3Quadtree<[number, number]>();
        if (isometric) {
          // Where they're drawn, since foreshortening changes which is nearest.  Pan / zoom scales
          // every distance alike, so it's left out and panning needn't rebuild the tree.
          const at = (d: any) => {
            const z = lift ? ctx.heightOf(d)[1] : 0;
            return applyMatrix(isometric, {
              x: flatX(d) + panel.x + (lift?.x ?? 0) * z,
              y: flatY(d) + panel.y + (lift?.y ?? 0) * z,
            });
          };
          tree.x((d) => at(d).x).y((d) => at(d).y);
        } else {
          tree.x(flatX).y(flatY);
        }
        return tree.addAll(flatData as [number, number][]);
      };

      quadtrees = new Map(panels.map(([panel, data]) => [panel.key, build(data, panel)]));
      treeScales = remappable ? { x: xScale, y: yScale } : null;
      treeInputs = inputs;
    };
    const timer = settle ? setTimeout(run, settle) : (queueMicrotask(run), undefined);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
</script>

{#if debug}
  {#await import('./TooltipQuadtreeDebug.svelte') then { default: TooltipQuadtreeDebug }}
    <TooltipQuadtreeDebug {mode} trees={quadtrees.values()} />
  {/await}
{/if}
