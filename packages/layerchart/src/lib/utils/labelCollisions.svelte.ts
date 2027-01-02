import { untrack } from 'svelte';
import type { OcclusionRect } from './occlusion.js';

/** A part of a label on screen */
export type LabelBox = OcclusionRect & {
  /** Pixels of room kept around it, in place of its group's */
  padding?: number;
  /** Placed though it overlaps one placed before (and still keeping those after it from it) */
  overlap?: boolean;
};

/** A label that may be placed, where it would be on screen */
export type LabelCandidate = {
  /** Its box (or boxes, ex. along a line) on screen */
  boxes: LabelBox | LabelBox[];
  /**
   * Other ways to place it, tried in turn where `boxes` overlap (ex. its text on another side of its
   * point): first the one it was placed by last time, unless that's only `part` of it (so what's
   * left out comes back once it fits)
   */
  others?: { boxes: LabelBox[]; part?: boolean }[];
  /** Placed before those of its group with a lower one */
  priority: number;
  /**
   * The same for the same label however the map moves (ex. its feature's name and place on Earth),
   * to know it again between placements: among those of its group with the same `priority`, those
   * placed last time are placed first (so one of a chain of overlapping labels shown isn't swapped
   * for another as the map moves), then by it; else in the order given.  Its group's own: another
   * group's may have the same (ex. two of a map style's layers naming the same place).
   */
  id?: string;
  /**
   * Whether it's left out after all (ex. hidden behind terrain), asked only where it'd be placed
   * otherwise: so a costly answer is found for few of them
   */
  hidden?: () => boolean;
  /**
   * Only fading out, never placed (nor keeping others from its spot): ex. a map label whose tile
   * is gone, kept at its spot while it fades
   */
  leaving?: boolean;
};

/**
 * Pixels past the chart's edges its labels are placed in too, though not drawn, so which of two
 * overlapping is kept doesn't change as one of them crosses the edge (as the map moves)
 */
export const offscreenMargin = 100;

/** Milliseconds the zoom stays put for it to have stopped changing (between a wheel's steps) */
const zoomPause = 150;

/** Pixels across each cell of the grid placed boxes are found by */
const CELL = 64;

type Group = {
  candidates: () => readonly LabelCandidate[];
  padding: () => number;
  order: () => number;
  /** Each of its labels placed, or fading out, by its key */
  shown: Map<Key, Shown>;
};

/** A label's key between placements, in its group: its `id`, else itself */
type Key = string | LabelCandidate;

/**
 * Which way a label is placed (`0` by its `boxes`, else one of its `others`, `-1` if it isn't), and
 * how shown it was each way (0 to 1) at a time, fading toward it since
 */
type Shown = { placed: number; opacity: Map<number, number>; at: number };

/**
 * How labels are placed while the zoom changes: zooming in, those shown kept (they only spread
 * apart) before others fill the gaps; zooming out, only those shown, some left out as they crowd
 * (so none left out by one comes straight back as another is left out in turn)
 */
type Zooming = 'in' | 'out' | null;

/**
 * Labels from several groups (ex. a map style's label layers) kept from overlapping one another:
 * groups declared later placed first (as a style's layers on top are), each's by its `priority`,
 * each label only where it overlaps none placed before.
 *
 * As they move (ex. with the map), which are placed is found again at most every `fadeDuration`
 * milliseconds (those placed moving along in between), and labels fade in and out over it, so
 * fewer change at once, and none suddenly.  While the `zoom` changes, those shown are kept
 * zooming in, and none are added zooming out, so fewer blink out and back; placed as usual once
 * it stops.  Zoomed out, the labels crowd together, so once the zoom stops changing they're placed
 * again sooner (at once, 1.5 zoom levels out).
 */
export class LabelCollisions {
  #groups = $state.raw<Group[]>([]);
  #added = 0;
  #fadeDuration: number;
  #zoom: (() => number) | undefined;

  /** Bumped each frame while labels fade, or a placement waits */
  #tick = $state(0);
  #frame: number | null = null;
  /** Whether it looked to again, when last looked at */
  #waiting = false;
  /** When last placed (none yet), and the candidates and paddings placed then */
  #placedAt = -Infinity;
  #inputs: unknown[] = [];
  /** The zoom when last placed, and when last looked at (so whether it's still changing) */
  #placedZoom = 0;
  #seenZoom = NaN;
  /** When the zoom last changed, and which way; and how last placed */
  #zoomedAt = -Infinity;
  #zoomedIn = false;
  #placedZooming: Zooming = null;

  constructor({
    fadeDuration = 300,
    zoom,
  }: {
    fadeDuration?: number;
    /** The map's zoom (a power of 2 for each level), for placing sooner as it zooms out */
    zoom?: () => number;
  } = {}) {
    this.#fadeDuration = fadeDuration;
    this.#zoom = zoom;
  }

  /**
   * Place a group's labels among the others' until the returned cleanup runs, by its `order`
   * (ex. a component's `siblingPosition()`), else the order added
   */
  add(
    candidates: () => readonly LabelCandidate[],
    padding: () => number = () => 0,
    order?: () => number
  ) {
    const added = this.#added++;
    const group: Group = { candidates, padding, order: order ?? (() => added), shown: new Map() };
    untrack(() => (this.#groups = [...this.#groups, group]));
    return () => {
      // Not written in a teardown itself (Svelte can lose those writes): just after
      queueMicrotask(() => (this.#groups = this.#groups.filter((g) => g !== group)));
    };
  }

  /** Milliseconds labels take to fade in or out, and at most between placements */
  get fadeDuration() {
    return this.#fadeDuration;
  }

  /** Whether labels are fading, or wait to be placed (as it is now, not followed) */
  get busy() {
    return this.#waiting && untrack(() => this.#groups).length > 0;
  }

  /** The labels drawn, of every group's: those placed, and those fading out */
  get placed(): Set<LabelCandidate> {
    return this.#result.drawn;
  }

  /** How shown a label drawn is, from 0 to 1: less while fading in or out */
  opacity(candidate: LabelCandidate) {
    const shown = this.#result.shown.get(candidate);
    return shown ? Math.min(1, total(shown)) : 1;
  }

  /**
   * Which ways a label is drawn (`0` by its `boxes`, else one of its `others`), and how shown it is
   * each way: more than one while it fades from one to another
   */
  shown(candidate: LabelCandidate): readonly [way: number, opacity: number][] {
    return this.#result.shown.get(candidate) ?? [[0, 1]];
  }

  #result = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.#tick;
    const groups = [...this.#groups].sort((a, b) => b.order() - a.order());
    const inputs = groups.flatMap((group) => [group.candidates(), group.padding()]);
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const fade = this.#fadeDuration;
    const first = this.#placedAt === -Infinity;
    const changed =
      inputs.length !== this.#inputs.length || inputs.some((input, i) => input !== this.#inputs[i]);
    // How far zoomed out since last placed, as a share of the wait (taken off once the zoom stops
    // changing, so not adding to the work while it does)
    const zoom = this.#zoom?.() ?? 0;
    const sooner = Math.max(0, (this.#placedZoom - zoom) / 1.5);
    const settled = zoom === this.#seenZoom;
    if (!settled && !Number.isNaN(this.#seenZoom)) {
      this.#zoomedAt = now;
      this.#zoomedIn = zoom > this.#seenZoom;
    }
    this.#seenZoom = zoom;
    const due = fade <= 0 || first || now - this.#placedAt >= fade * (settled ? 1 - sooner : 1);
    // Zooming while it changed just now (a wheel's steps, or a pinch's, one zoom)
    const zooming: Zooming =
      fade > 0 && !first && now - this.#zoomedAt < zoomPause
        ? this.#zoomedIn
          ? 'in'
          : 'out'
        : null;
    // (Placed again as usual at once when it stops, though nothing's moved since)
    const stopped = this.#placedZooming !== null && zooming === null;
    if ((changed && due) || stopped) {
      const placed = this.#place(groups, zooming);
      // Each fading from where it is now (not jumping ahead, which would pop): in if placed, else
      // out
      for (const [i, { shown: labels }] of groups.entries()) {
        for (const [key, shown] of labels) {
          const opacity = new Map(this.#shownAt(shown, now));
          labels.set(key, { placed: placed[i].get(key) ?? -1, opacity, at: now });
        }
        for (const [key, way] of placed[i]) {
          // (A new one shown at once the first time, else faded in)
          if (!labels.has(key))
            labels.set(key, { placed: way, opacity: new Map([[way, first ? 1 : 0]]), at: now });
        }
      }
      this.#placedAt = now;
      this.#placedZoom = zoom;
      this.#placedZooming = zooming;
      this.#inputs = inputs;
    }

    // Those placed (moved along with their candidates since), and those fading out
    const drawn = new Set<LabelCandidate>();
    const ways = new Map<LabelCandidate, [number, number][]>();
    let fading = false;
    for (const group of groups) {
      for (const candidate of group.candidates()) {
        const shown = group.shown.get(candidate.id ?? candidate);
        if (!shown) continue;
        const each = this.#shownAt(shown, now);
        if (!each.length) continue;
        drawn.add(candidate);
        ways.set(candidate, each);
        if (each.some(([way, value]) => way !== shown.placed || value < 1)) fading = true;
      }
      // (Forgotten once faded out)
      for (const [key, shown] of group.shown) {
        if (!this.#shownAt(shown, now).length) group.shown.delete(key);
      }
    }

    // (Looked at again each frame till placed as usual, once zooming)
    this.#waiting = fading || (changed && !due) || this.#placedZooming !== null;
    if (this.#waiting && typeof requestAnimationFrame !== 'undefined') {
      this.#frame ??= requestAnimationFrame(() => {
        this.#frame = null;
        this.#tick++;
      });
    }
    return { drawn, shown: ways };
  });

  /** How shown a label is each way at a time: faded toward the one it's placed by since its `at` */
  #shownAt({ placed, opacity, at }: Shown, now: number): [number, number][] {
    const fade = this.#fadeDuration;
    if (fade <= 0) return placed < 0 ? [] : [[placed, 1]];
    const change = (now - at) / fade;
    const ways: [number, number][] = [];
    if (placed >= 0) ways.push([placed, Math.min(1, (opacity.get(placed) ?? 0) + change)]);
    for (const [way, value] of opacity) {
      if (way !== placed && value > change) ways.push([way, value - change]);
    }
    return ways;
  }

  /** Which of each group's labels are placed, by their keys, and which way each is (as `zooming` says) */
  #place(groups: Group[], zooming: Zooming) {
    const placed = groups.map(() => new Map<Key, number>());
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
    /** Whether a box is within `padding` of one placed */
    const overlaps = (r: OcclusionRect, padding: number) =>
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
      );
    const shown = (group: Group, candidate: LabelCandidate) =>
      (group.shown.get(candidate.id ?? candidate)?.placed ?? -1) >= 0;
    const sorted = groups.map((group) =>
      [...group.candidates()].sort(
        (a, b) =>
          b.priority - a.priority ||
          (a.id == null || b.id == null || a.id === b.id
            ? 0
            : Number(shown(group, b)) - Number(shown(group, a)) || (a.id < b.id ? -1 : 1))
      )
    );
    // Those shown, then (unless zooming out) the others; else all together
    const passes = zooming === 'in' ? [true, false] : zooming === 'out' ? [true] : [null];
    for (const pass of passes) {
      for (const [i, group] of groups.entries()) {
        const padding = group.padding();
        for (const candidate of sorted[i]) {
          if (candidate.leaving || (pass !== null && shown(group, candidate) !== pass)) continue;
          const key = candidate.id ?? candidate;
          const others = candidate.others ?? [];
          const last = group.shown.get(key)?.placed ?? -1;
          let way = -1;
          let boxes: LabelBox[] = [];
          // (The one it was placed by last time first, then each in turn)
          const again = last > 0 && !others[last - 1]?.part;
          for (let n = again ? -1 : 0; n <= others.length; n++) {
            const index = n < 0 ? last : n;
            const tried = index ? others[index - 1]?.boxes : candidate.boxes;
            if (!tried) continue;
            boxes = Array.isArray(tried) ? tried : [tried];
            if (boxes.some((r) => !r.overlap && overlaps(r, r.padding ?? padding))) continue;
            way = index;
            break;
          }
          if (way < 0 || candidate.hidden?.()) continue;
          placed[i].set(key, way);
          for (const r of boxes) {
            cellsOf(r, 0, (key) => {
              const cell = grid.get(key);
              if (cell) cell.push(r);
              else grid.set(key, [r]);
            });
          }
        }
      }
    }
    return placed;
  }
}

/** How shown a label is in all, however many ways */
function total(shown: readonly [number, number][]) {
  return shown.reduce((sum, [, opacity]) => sum + opacity, 0);
}
