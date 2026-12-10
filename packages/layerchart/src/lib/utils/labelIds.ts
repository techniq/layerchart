/**
 * Keeping a map label the same label as the tiles it comes from change (ex. as the map zooms from
 * one level's tiles to the next's, each with its own copy of a place, at a slightly different spot
 * for the tile's precision): so it stays placed, rather than one going and another fading in.
 */

/** A label of a pass: what it reads (and of which layer), where it is, and its own id */
export type LabelSpot = {
  /** What tells it from labels nearby that it's not (ex. its layer and text) */
  group: string;
  /** Where it is, in any units the same from pass to pass (ex. shares of the world) */
  x: number;
  y: number;
  id: string;
  /** How near one of its group in the pass before must be to be it, in the same units */
  near: number;
};

type Kept = { x: number; y: number; id: string };

export class LabelIds {
  /** The pass before's, by group */
  #last = new Map<string, Kept[]>();

  /**
   * Each label's id: that of the nearest one of its group in the pass before (within its `near`,
   * and not already taken), else its own.  `null` for one within `near` of another of its group
   * earlier in this pass (ex. a place from two tiles at once, one of each zoom): a copy, to leave
   * out.
   */
  match(spots: readonly LabelSpot[]): (string | null)[] {
    const next = new Map<string, Kept[]>();
    const taken = new Set<string>();
    const ids = spots.map(({ group, x, y, id, near }) => {
      let kept = next.get(group);
      if (!kept) next.set(group, (kept = []));
      const nearTo = (k: Kept) => Math.hypot(k.x - x, k.y - y) <= near;
      if (kept.some(nearTo)) return null;
      let best: Kept | undefined;
      let bestDistance = Infinity;
      for (const k of this.#last.get(group) ?? []) {
        if (taken.has(k.id)) continue;
        const distance = Math.hypot(k.x - x, k.y - y);
        if (distance <= near && distance < bestDistance) {
          best = k;
          bestDistance = distance;
        }
      }
      const resolved = best ? best.id : taken.has(id) ? null : id;
      if (resolved == null) return null;
      taken.add(resolved);
      kept.push({ x, y, id: resolved });
      return resolved;
    });
    this.#last = next;
    return ids;
  }

  /** Labels gone from this pass kept for the next to find, as `match` keeps its own */
  keep(spots: readonly LabelSpot[]) {
    for (const { group, x, y, id } of spots) {
      let kept = this.#last.get(group);
      if (!kept) this.#last.set(group, (kept = []));
      kept.push({ x, y, id });
    }
  }
}
