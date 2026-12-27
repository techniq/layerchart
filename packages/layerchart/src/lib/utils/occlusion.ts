import { sortFunc } from '@layerstack/utils';

/** Axis-aligned bounding box in pixel space. */
export type OcclusionRect = { x: number; y: number; width: number; height: number };

export type OcclusionOptions<T> = {
  /**
   * Priority accessor — higher-priority items are placed first and win ties
   * against overlapping lower-priority items. Defaults to input order.
   */
  priority?: (item: T) => number;
  /** Minimum gap (in pixels) required between kept boxes. */
  padding?: number;
};

/** Whether two boxes overlap, or are within `padding` of each other */
export function overlaps(a: OcclusionRect, b: OcclusionRect, padding = 0) {
  return (
    a.x - padding < b.x + b.width &&
    a.x + a.width + padding > b.x &&
    a.y - padding < b.y + b.height &&
    a.y + a.height + padding > b.y
  );
}

/**
 * Greedy label occlusion (à la https://observablehq.com/@d3/occlusion): sort by
 * priority, then keep each item only if its box doesn't overlap an already-kept
 * one — dropping the rest. Returns the kept items (in priority order).
 *
 * An item can take several boxes (ex. a label curving along a line, in boxes down it),
 * kept only if none overlaps a kept one.
 *
 * Brute-force `O(n·k)` overlap testing, where `k` is the (bounded) number kept —
 * effectively linear for realistic label counts, so no spatial index is needed.
 */
export function occlude<T>(
  items: T[],
  bounds: (item: T) => OcclusionRect | OcclusionRect[],
  options: OcclusionOptions<T> = {}
): T[] {
  const { priority, padding = 0 } = options;

  // Highest priority first; equal priorities keep input order (stable sort).
  const ordered = priority ? [...items].sort(sortFunc(priority, 'desc')) : items;

  const kept: T[] = [];
  const keptRects: OcclusionRect[] = [];

  for (const item of ordered) {
    const box = bounds(item);
    const rects = Array.isArray(box) ? box : [box];
    const occluded = rects.some((r) => keptRects.some((k) => overlaps(r, k, padding)));
    if (!occluded) {
      kept.push(item);
      keptRects.push(...rects);
    }
  }

  return kept;
}
