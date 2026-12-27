import type { Snippet } from 'svelte';
import type { Accessor } from '$lib/utils/common.js';
import type { MotionNoneOption, MotionTweenOption } from '$lib/utils/motion.svelte.js';

/** Points merged into one, or a point on its own */
export type ClusterItem<T = any> = {
  /** The same for the same points however the chart pans and zooms, to key an `{#each}` by */
  key: string;
  /** Pixel x of the middle of its points */
  x: number;
  /** Pixel y of the middle of its points */
  y: number;
  /** Number of points: `1` for one on its own */
  count: number;
  /** Its rows, ex. to average a value of theirs, or for the tooltip */
  data: T[];
};

export type ClusterPropsWithoutHTML<T = any> = {
  /** Rows to cluster.  Falls back to the chart's (or facet panel's) data. */
  data?: T[];
  /** Horizontal position accessor, or longitude on a geo chart.  Defaults to the chart's `x`. */
  x?: Accessor<T>;
  /** Vertical position accessor, or latitude on a geo chart.  Defaults to the chart's `y`. */
  y?: Accessor<T>;
  /**
   * How near points are merged, in pixels.
   * @default 50
   */
  radius?: number;
  /**
   * How many points it takes to merge them, those with fewer near them left on their own.
   * @default 2
   */
  minPoints?: number;
  /**
   * The deepest zoom points are merged at, each on its own past it.  On a map, its zoom as tiles
   * have it (`0` for the whole world 512 pixels across, each one twice as large as the last);
   * otherwise how many times over the chart is zoomed in to twice the size.
   * @default 16
   */
  maxZoom?: number;
  /**
   * Eases clusters out of the one they split from as the chart zooms in, and back into it zooming
   * out, ex. `{ type: 'tween', duration: 300, easing: cubicOut }`.  They keep to the chart meanwhile,
   * however it's panned and zoomed, where `motion` on the marks drawn would have them trail behind.
   */
  motion?: MotionTweenOption | MotionNoneOption;
  /**
   * Draws the clusters (those in view), with `expand` to zoom in on one until it splits (on a chart
   * with a `domain` or `projection` transform)
   */
  children?: Snippet<[{ clusters: ClusterItem<T>[]; expand: (cluster: ClusterItem<T>) => void }]>;
};

export type ClusterProps<T = any> = ClusterPropsWithoutHTML<T>;

/** A point, or points merged into one, placed the same however the chart is panned and zoomed */
export type ClusterNode<T = any> = {
  /** The first of its points, among those given */
  index: number;
  x: number;
  y: number;
  count: number;
  /** The zoom its points were merged at: `null` for a point */
  zoom: number | null;
  /** Its points are all in one place, so no zoom splits it */
  together: boolean;
  /** What was merged into it */
  parts: ClusterNode<T>[] | null;
  /** What it was merged into, once a zoom that does has been found */
  into: ClusterNode<T> | null;
  data: T[] | null;
};

/** A node's rows, found once */
export function clusterData<T>(node: ClusterNode<T>): T[] {
  return (node.data ??= node.parts!.flatMap(clusterData));
}

/** Nodes with those within an ellipse (`rx`, `ry`) of one another merged, each about the first of them */
export function mergeNodes<T>(
  nodes: ClusterNode<T>[],
  { rx, ry, zoom, minPoints }: { rx: number; ry: number; zoom: number; minPoints: number }
): ClusterNode<T>[] {
  if (!(rx > 0 && ry > 0)) return nodes;
  // By cells as large as the ellipse's radii, so those within it are in a cell or those around it
  const cells = new Map<number, ClusterNode<T>[]>();
  const cellOf = (column: number, row: number) => column * 2 ** 26 + row;
  for (const node of nodes) {
    const cell = cellOf(Math.floor(node.x / rx), Math.floor(node.y / ry));
    const others = cells.get(cell);
    if (others) others.push(node);
    else cells.set(cell, [node]);
  }

  const result: ClusterNode<T>[] = [];
  const merged = new Set<ClusterNode<T>>();
  for (const node of nodes) {
    if (merged.has(node)) continue;
    merged.add(node);
    const parts = [node];
    let count = node.count;
    const column = Math.floor(node.x / rx);
    const row = Math.floor(node.y / ry);
    for (let c = column - 1; c <= column + 1; c++) {
      for (let r = row - 1; r <= row + 1; r++) {
        for (const other of cells.get(cellOf(c, r)) ?? []) {
          if (merged.has(other)) continue;
          if (((other.x - node.x) / rx) ** 2 + ((other.y - node.y) / ry) ** 2 > 1) continue;
          parts.push(other);
          count += other.count;
        }
      }
    }
    if (parts.length === 1 || count < minPoints) {
      result.push(node);
      continue;
    }
    let [x, y, together] = [0, 0, true];
    for (const part of parts) {
      merged.add(part);
      x += part.x * part.count;
      y += part.y * part.count;
      together &&= part.together && part.x === node.x && part.y === node.y;
    }
    const cluster: ClusterNode<T> = {
      index: node.index,
      x: together ? node.x : x / count,
      y: together ? node.y : y / count,
      count,
      zoom,
      together,
      parts,
      into: null,
      data: null,
    };
    for (const part of parts) part.into = cluster;
    result.push(cluster);
  }
  return result;
}

type ClusterZoomsOptions = {
  maxZoom: number;
  minPoints: number;
  /** How near points are merged at a zoom, across and down */
  radiusAt: (zoom: number) => [rx: number, ry: number];
};

/**
 * Points merged at each whole zoom, from the deepest out, each from the one below it: so zooming in
 * only ever splits them, and between zooms (or panning) they stay as they are.  Each found when
 * it's first asked for.
 */
export class ClusterZooms<T = any> {
  readonly #points: ClusterNode<T>[];
  readonly #options: ClusterZoomsOptions;
  readonly #zooms = new Map<number, ClusterNode<T>[]>();
  #outermost: number;

  constructor(points: { x: number; y: number; data: T }[], options: ClusterZoomsOptions) {
    this.#points = points.map(({ x, y, data }, index) => ({
      index,
      x,
      y,
      count: 1,
      zoom: null,
      together: true,
      parts: null,
      into: null,
      data: [data],
    }));
    this.#options = options;
    this.#outermost = Math.floor(options.maxZoom) + 1;
  }

  /** The clusters at a zoom (each point on its own past the deepest) */
  at(zoom: number): ClusterNode<T>[] {
    const { maxZoom, minPoints, radiusAt } = this.#options;
    const whole = Math.max(-20, Math.floor(zoom));
    if (!(whole <= maxZoom)) return this.#points;
    while (this.#outermost > whole) {
      const from = this.#zooms.get(this.#outermost) ?? this.#points;
      const next = --this.#outermost;
      const [rx, ry] = radiusAt(next);
      this.#zooms.set(next, mergeNodes(from, { rx, ry, zoom: next, minPoints }));
    }
    return this.#zooms.get(whole)!;
  }

  /**
   * The clusters part way between two whole zooms, and where each is: those of the deeper one, on
   * their way out of (or into) what they're merged into at the other
   */
  between(zoom: number): { node: ClusterNode<T>; x: number; y: number }[] {
    const outer = Math.floor(zoom);
    const t = zoom - outer;
    if (t === 0) return this.at(zoom).map((node) => ({ node, x: node.x, y: node.y }));
    this.at(outer);
    return this.at(outer + 1).map((node) => {
      let from = node;
      while (from.into && from.into.zoom! >= outer) from = from.into;
      return { node, x: from.x + (node.x - from.x) * t, y: from.y + (node.y - from.y) * t };
    });
  }
}
