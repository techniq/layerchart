<script lang="ts" module>
  export type {
    ClusterItem,
    ClusterProps,
    ClusterPropsWithoutHTML,
  } from './Cluster.shared.svelte.js';
</script>

<!--
  @component
  Merges points too near one another to tell apart, splitting them as the chart zooms in: the
  clusters handed to `children` to draw, as `Dodge` does its items.  Not on a globe.
-->
<script lang="ts" generics="T = any">
  import { getChartContext } from '$lib/contexts/chart.js';
  import { getMarkData } from '$lib/contexts/facet.js';
  import { getGeoContext } from '$lib/contexts/geo.js';
  import { accessor as resolveAccessor } from '$lib/utils/common.js';
  import { createMotion } from '$lib/utils/motion.svelte.js';
  import {
    clusterData,
    ClusterZooms,
    type ClusterItem,
    type ClusterNode,
    type ClusterProps,
  } from './Cluster.shared.svelte.js';

  let {
    data: dataProp,
    x: xProp,
    y: yProp,
    radius = 50,
    minPoints = 2,
    maxZoom = 16,
    motion,
    children,
  }: ClusterProps<T> = $props();

  const ctx = getChartContext();
  const geo = getGeoContext();
  const markData = getMarkData();

  ctx.registerComponent({
    name: 'Cluster',
    kind: 'composite-mark',
    // Its own rows count toward the chart's domain, as a `Points` would
    markInfo: () => ({ data: dataProp, x: xProp, y: yProp }),
  });

  const xAccessor = $derived(xProp != null ? resolveAccessor(xProp) : ctx.x);
  const yAccessor = $derived(yProp != null ? resolveAccessor(yProp) : ctx.y);
  const data = $derived(markData(dataProp) as T[]);

  /** Whether the chart zooms by its domains, or its projection (a `canvas` zoom enlarges it all alike) */
  const mode = $derived(ctx.transform.mode);
  const domainScale = $derived(mode === 'domain' ? ctx.transform.scale : 1);
  const [zoomsX, zoomsY] = $derived([ctx.transform.axis !== 'y', ctx.transform.axis !== 'x']);

  /** Pixels across the world, at a map's zoom 0 */
  const worldSize = 512;
  /** A map's radius in pixels (of its world, `2π` of them across) */
  const mapScale = $derived(geo.projection?.scale?.());

  const zoom = $derived(
    Math.log2(mapScale == null ? domainScale : (mapScale * 2 * Math.PI) / worldSize)
  );

  /** A row's pixel through the chart's scales (the middle of its band, for a band scale's) */
  const through = (scale: any, accessor: (d: any) => any) => {
    const offset = (scale.bandwidth?.() ?? 0) / 2;
    return (d: T) => Number(scale(accessor(d))) + offset;
  };

  /**
   * Each row's place, however the chart is panned and zoomed: on a map, with its projection a pixel
   * in radius about its center; otherwise in pixels of the chart zoomed all the way out
   */
  const points = $derived.by(() => {
    let place: (d: T) => [number, number] | null;
    if (geo.projection) {
      const projection = geo.untransformedProjection ?? geo.projection;
      const k = projection.scale?.() ?? 1;
      const [tx, ty] = projection.translate?.() ?? [0, 0];
      place = (d) => {
        const at = projection([Number(xAccessor(d)), Number(yAccessor(d))]);
        return at && [(at[0] - tx) / k, (at[1] - ty) / k];
      };
    } else {
      const x = through(ctx.baseXScale, xAccessor);
      const y = through(ctx.baseYScale, yAccessor);
      place = (d) => [x(d), y(d)];
    }
    const placed: { x: number; y: number; data: T }[] = [];
    for (const d of data) {
      const at = place(d);
      if (at && Number.isFinite(at[0]) && Number.isFinite(at[1])) {
        placed.push({ x: at[0], y: at[1], data: d });
      }
    }
    return placed;
  });

  const isMap = $derived(mapScale != null);
  const zooms = $derived(
    new ClusterZooms<T>(points, {
      minPoints,
      maxZoom,
      radiusAt: isMap
        ? (zoom) => {
            const r = (radius * 2 * Math.PI) / (worldSize * 2 ** zoom);
            return [r, r];
          }
        : (zoom) => [radius / (zoomsX ? 2 ** zoom : 1), radius / (zoomsY ? 2 ** zoom : 1)],
    })
  );

  /** The whole zoom it's at (a hair under one is that one, as rounding has it), of those that differ */
  const level = $derived(Math.max(-20, Math.min(Math.floor(zoom + 1e-6), Math.floor(maxZoom) + 1)));
  // svelte-ignore state_referenced_locally
  const easedLevel = createMotion(level, () => level, motion);

  // Never more than a zoom behind, as those of one far deeper would be too many to draw zoomed out
  const nodes = $derived(
    zooms.between(Math.max(level - 1, Math.min(easedLevel.current, level + 1)))
  );

  /**
   * Places to pixels, along one axis of the chart's scales: found from the rows farthest apart along
   * it, as any scale pans and zooms them all alike
   */
  function along(axis: 'x' | 'y') {
    let [low, high] = [points[0], points[0]];
    for (const point of points) {
      if (point[axis] < low[axis]) low = point;
      if (point[axis] > high[axis]) high = point;
    }
    return { low, high };
  }
  const xSpan = $derived(along('x'));
  const ySpan = $derived(along('y'));
  function placer(
    axis: 'x' | 'y',
    { low, high }: ReturnType<typeof along>,
    pixel: (d: T) => number
  ) {
    const from = pixel(low.data);
    const span = high[axis] - low[axis];
    const k = span ? (pixel(high.data) - from) / span : 1;
    return (at: number) => from + (at - low[axis]) * k;
  }

  const position = $derived.by((): ((at: { x: number; y: number }) => { x: number; y: number }) => {
    if (geo.projection) {
      const k = mapScale ?? 1;
      const [tx, ty] = geo.projection.translate?.() ?? [0, 0];
      return ({ x, y }) => ({ x: tx + x * k, y: ty + y * k });
    }
    const x = placer('x', xSpan, through(ctx.xScale, xAccessor));
    const y = placer('y', ySpan, through(ctx.yScale, yAccessor));
    return (at) => ({ x: x(at.x), y: y(at.y) });
  });

  /** Each cluster drawn, to `expand` it */
  const nodeOf = new WeakMap<ClusterItem<T>, ClusterNode<T>>();

  const clusters = $derived.by(() => {
    if (!nodes.length) return [];
    const { padding, width, height } = ctx;
    // Zoomed in, only those in view, or near enough for what's drawn of them to be
    const culled = mode === 'domain' || mode === 'projection';
    const items: ClusterItem<T>[] = [];
    for (const { node, ...at } of nodes) {
      const { x, y } = position(at);
      if (
        culled &&
        (x < -padding.left - radius ||
          x > width + padding.right + radius ||
          y < -padding.top - radius ||
          y > height + padding.bottom + radius)
      ) {
        continue;
      }
      const item: ClusterItem<T> = {
        key: node.zoom == null ? `${node.index}` : `${node.index}@${node.zoom}`,
        x,
        y,
        count: node.count,
        data: clusterData(node),
      };
      nodeOf.set(item, node);
      items.push(item);
    }
    // The largest over the rest as they come out from under it, or go back
    if (motion) items.sort((a, b) => a.count - b.count);
    return items;
  });

  /** Zoom in on a cluster, as far as it takes for it to split */
  function expand(cluster: ClusterItem<T>) {
    const node = nodeOf.get(cluster);
    // (One point, or several in one place, has nothing to split into)
    if (!node || node.zoom == null || node.together) return;
    if (mode !== 'domain' && mode !== 'projection') return;
    const k = 2 ** (node.zoom + 1 - zoom);
    ctx.transform.zoomTo(position(node), { width: ctx.width / k, height: ctx.height / k });
  }
</script>

{@render children?.({ clusters, expand })}
