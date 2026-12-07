import { untrack } from 'svelte';
import type { OcclusionRect } from './occlusion.js';

/** A label that may be placed, where it would be on screen */
export type LabelCandidate = {
  /** Its box (or boxes, ex. along a line) on screen */
  boxes: OcclusionRect | OcclusionRect[];
  /** Placed before those of its group with a lower one */
  priority: number;
  /**
   * Left out within `spacing` pixels of a placed label of the same `key` (ex. a street's name,
   * once in a while along it), measured between their `x` / `y`
   */
  repeat?: { key: string; x: number; y: number; spacing: number };
};

type Group = {
  candidates: () => readonly LabelCandidate[];
  padding: () => number;
  order: number;
};

/**
 * Labels from several groups (ex. a map style's label layers) kept from overlapping one another:
 * groups added later placed first (as a style's layers on top are), each's by its `priority`,
 * each label only where it overlaps none placed before
 */
export class LabelCollisions {
  #groups = $state.raw<Group[]>([]);
  #added = 0;

  /**
   * Place a group's labels among the others' until the returned cleanup runs: added in order,
   * so call it as the group is created (ex. as a component is)
   */
  add(candidates: () => readonly LabelCandidate[], padding: () => number = () => 0) {
    const group: Group = { candidates, padding, order: this.#added++ };
    untrack(() => (this.#groups = [...this.#groups, group]));
    return () => {
      // Not written in a teardown itself (Svelte can lose those writes): just after
      queueMicrotask(() => (this.#groups = this.#groups.filter((g) => g !== group)));
    };
  }

  /** The labels placed, of every group's */
  readonly placed = $derived.by(() => {
    const placed = new Set<LabelCandidate>();
    const rects: OcclusionRect[] = [];
    const repeats = new Map<string, { x: number; y: number }[]>();
    const groups = [...this.#groups].sort((a, b) => b.order - a.order);
    for (const group of groups) {
      const padding = group.padding();
      // (Ties in the order given)
      const candidates = [...group.candidates()].sort((a, b) => b.priority - a.priority);
      for (const candidate of candidates) {
        const { repeat } = candidate;
        if (repeat) {
          const same = repeats.get(repeat.key);
          if (same?.some((o) => Math.hypot(o.x - repeat.x, o.y - repeat.y) < repeat.spacing))
            continue;
        }
        const boxes = Array.isArray(candidate.boxes) ? candidate.boxes : [candidate.boxes];
        const overlaps = boxes.some((r) =>
          rects.some(
            (k) =>
              r.x - padding < k.x + k.width &&
              r.x + r.width + padding > k.x &&
              r.y - padding < k.y + k.height &&
              r.y + r.height + padding > k.y
          )
        );
        if (overlaps) continue;
        placed.add(candidate);
        rects.push(...boxes);
        if (repeat) {
          const same = repeats.get(repeat.key) ?? [];
          same.push({ x: repeat.x, y: repeat.y });
          repeats.set(repeat.key, same);
        }
      }
    }
    return placed;
  });
}
