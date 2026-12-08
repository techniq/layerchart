import { untrack } from 'svelte';
import type { OcclusionRect } from './occlusion.js';

/** A label that may be placed, where it would be on screen */
export type LabelCandidate = {
  /** Its box (or boxes, ex. along a line) on screen */
  boxes: OcclusionRect | OcclusionRect[];
  /** Placed before those of its group with a lower one */
  priority: number;
  /**
   * The same for the same label however the map moves (ex. its feature's name and place on Earth),
   * to know it again between placements: among those of its group with the same `priority`, those
   * placed last time are placed first (so one of a chain of overlapping labels shown isn't swapped
   * for another as the map moves), then by it; else in the order given
   */
  id?: string;
  /**
   * Whether it's left out after all (ex. hidden behind terrain), asked only where it'd be placed
   * otherwise: so a costly answer is found for few of them
   */
  hidden?: () => boolean;
};

/**
 * Pixels past the chart's edges its labels are placed in too, though not drawn, so which of two
 * overlapping is kept doesn't change as one of them crosses the edge (as the map moves)
 */
export const offscreenMargin = 100;

/** Pixels across each cell of the grid placed boxes are found by */
const CELL = 64;

type Group = {
  candidates: () => readonly LabelCandidate[];
  padding: () => number;
  order: number;
};

/** A label's key between placements: its `id`, else itself */
type Key = string | LabelCandidate;

/** Whether a label is placed, and how shown it was (0 to 1) at a time, fading toward it since */
type Shown = { placed: boolean; opacity: number; at: number };

/**
 * Labels from several groups (ex. a map style's label layers) kept from overlapping one another:
 * groups added later placed first (as a style's layers on top are), each's by its `priority`,
 * each label only where it overlaps none placed before.
 *
 * As they move (ex. with the map), which are placed is found again at most every `fadeDuration`
 * milliseconds (those placed moving along in between), and labels fade in and out over it, so
 * fewer change at once, and none suddenly.
 */
export class LabelCollisions {
  #groups = $state.raw<Group[]>([]);
  #added = 0;
  #fadeDuration: number;

  /** Bumped each frame while labels fade, or a placement waits */
  #tick = $state(0);
  #frame: number | null = null;
  /** When last placed (none yet), and the candidates and paddings placed then */
  #placedAt = -Infinity;
  #inputs: unknown[] = [];
  /** Each label placed, or fading out, by its key */
  #shown = new Map<Key, Shown>();

  constructor({ fadeDuration = 300 }: { fadeDuration?: number } = {}) {
    this.#fadeDuration = fadeDuration;
  }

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

  /** The labels drawn, of every group's: those placed, and those fading out */
  get placed(): Set<LabelCandidate> {
    return this.#result.drawn;
  }

  /** How shown a label drawn is, from 0 to 1: less while fading in or out */
  opacity(candidate: LabelCandidate) {
    return this.#result.opacity.get(candidate) ?? 1;
  }

  #result = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.#tick;
    const groups = [...this.#groups].sort((a, b) => b.order - a.order);
    const inputs = groups.flatMap((group) => [group.candidates(), group.padding()]);
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const fade = this.#fadeDuration;
    const first = this.#placedAt === -Infinity;
    const changed =
      inputs.length !== this.#inputs.length || inputs.some((input, i) => input !== this.#inputs[i]);
    const due = fade <= 0 || first || now - this.#placedAt >= fade;
    if (changed && due) {
      const placed = this.#place(groups);
      // Each fading from where it is now: in if placed, else out
      for (const [key, shown] of this.#shown) {
        const opacity = this.#opacityAt(shown, now);
        this.#shown.set(key, { placed: placed.has(key), opacity, at: now });
      }
      for (const key of placed) {
        // (A new one shown at once the first time, else faded in)
        if (!this.#shown.has(key))
          this.#shown.set(key, { placed: true, opacity: first ? 1 : 0, at: now });
      }
      this.#placedAt = now;
      this.#inputs = inputs;
    }

    // Those placed (moved along with their candidates since), and those fading out
    const drawn = new Set<LabelCandidate>();
    const opacity = new Map<LabelCandidate, number>();
    let fading = false;
    for (const group of groups) {
      for (const candidate of group.candidates()) {
        const shown = this.#shown.get(candidate.id ?? candidate);
        if (!shown) continue;
        const value = this.#opacityAt(shown, now);
        if (!shown.placed && value <= 0) continue;
        drawn.add(candidate);
        opacity.set(candidate, value);
        if (shown.placed ? value < 1 : value > 0) fading = true;
      }
    }
    // (Forgotten once faded out)
    for (const [key, shown] of this.#shown) {
      if (!shown.placed && this.#opacityAt(shown, now) <= 0) this.#shown.delete(key);
    }

    if ((fading || (changed && !due)) && typeof requestAnimationFrame !== 'undefined') {
      this.#frame ??= requestAnimationFrame(() => {
        this.#frame = null;
        this.#tick++;
      });
    }
    return { drawn, opacity };
  });

  /** How shown a label is at a time: faded toward placed or not since its `at` */
  #opacityAt({ placed, opacity, at }: Shown, now: number) {
    const fade = this.#fadeDuration;
    if (fade <= 0) return placed ? 1 : 0;
    const change = (now - at) / fade;
    return Math.min(1, Math.max(0, placed ? opacity + change : opacity - change));
  }

  /** Which labels are placed, by their keys */
  #place(groups: Group[]) {
    const placed = new Set<Key>();
    // The boxes placed, by the grid cells they cover (so each is checked against those near it)
    const grid = new Map<number, OcclusionRect[]>();
    const cellsOf = (r: OcclusionRect, pad: number, visit: (key: number) => boolean | void) => {
      const x1 = Math.floor((r.x + r.width + pad) / CELL);
      const y1 = Math.floor((r.y + r.height + pad) / CELL);
      for (let cx = Math.floor((r.x - pad) / CELL); cx <= x1; cx++) {
        for (let cy = Math.floor((r.y - pad) / CELL); cy <= y1; cy++) {
          if (visit(cx * 0x10000 + cy)) return true;
        }
      }
      return false;
    };
    const previous = (id: string) => this.#shown.get(id)?.placed ?? false;
    for (const group of groups) {
      const padding = group.padding();
      const candidates = [...group.candidates()].sort(
        (a, b) =>
          b.priority - a.priority ||
          (a.id == null || b.id == null || a.id === b.id
            ? 0
            : Number(previous(b.id)) - Number(previous(a.id)) || (a.id < b.id ? -1 : 1))
      );
      for (const candidate of candidates) {
        const boxes = Array.isArray(candidate.boxes) ? candidate.boxes : [candidate.boxes];
        const overlaps = boxes.some((r) =>
          cellsOf(r, padding, (key) =>
            grid
              .get(key)
              ?.some(
                (k) =>
                  r.x - padding < k.x + k.width &&
                  r.x + r.width + padding > k.x &&
                  r.y - padding < k.y + k.height &&
                  r.y + r.height + padding > k.y
              )
          )
        );
        if (overlaps || candidate.hidden?.()) continue;
        placed.add(candidate.id ?? candidate);
        for (const r of boxes) {
          cellsOf(r, 0, (key) => {
            const cell = grid.get(key);
            if (cell) cell.push(r);
            else grid.set(key, [r]);
          });
        }
      }
    }
    return placed;
  }
}
