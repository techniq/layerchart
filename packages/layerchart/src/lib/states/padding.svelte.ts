import { untrack } from 'svelte';

import type { ChartPropsWithoutHTML } from '$lib/components/Chart/Chart.svelte';
import type { PaddingSide } from '$lib/components/Chart/Chart.shared.svelte.js';
import type { Padding } from '$lib/utils/types.js';
import { defaultChartPadding } from '$lib/utils/common.js';

/** What decides a chart's padding */
type PaddingProps = Pick<
  ChartPropsWithoutHTML<any, any, any>,
  'padding' | 'axis' | 'legend' | 'radial' | 'children'
>;

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
type Side = (typeof SIDES)[number];

/** No `'auto'` sides — one shared instance, so a chart without any can tell with `===` */
const NO_SIDES: readonly Side[] = [];

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };

/** Whether a `padding` side fits what the axes draw: `'auto'`, or a function of what fits */
function isAutoSide(value: PaddingSide | undefined) {
  return value === 'auto' || typeof value === 'function';
}

/** Whether two rooms are the same on every side */
function sameRoom(a: Padding, b: Padding) {
  return SIDES.every((side) => a[side] === b[side]);
}

/** How long an `'auto'` side waits for the room reserved in it to settle before shrinking, in ms */
const SHRINK_DELAY = 150;

/**
 * A chart's padding: the `padding` prop resolved to pixels per side, with its `'auto'` sides (or
 * functions of what fits) sized to the room the axes reserve outside the plot.
 */
export class PaddingState {
  #getProps: () => PaddingProps;

  constructor(getProps: () => PaddingProps) {
    this.#getProps = getProps;
  }

  /**
   * The sides sized to fit what the axes draw outside the plot: set to `'auto'`, or a function of
   * what `'auto'` would be.  Empty when none are, so an axis knows not to measure.
   */
  autoSides = $derived.by(() => {
    const padding = this.#getProps().padding;
    if (padding === 'auto' || typeof padding === 'function') return SIDES;
    if (padding == null || typeof padding !== 'object') return NO_SIDES;
    const sides = SIDES.filter((side) => isAutoSide(padding[side]));
    return sides.length ? sides : NO_SIDES;
  });

  /**
   * Room reserved past each edge of the plot, by whoever reserved it.  Written from an effect once
   * an axis has measured its labels, never derived, as the labels depend on the plot size that the
   * padding decides — reading them from `current` would be a cycle.
   */
  #reserved = new Map<symbol, Padding>();

  /**
   * The room the `'auto'` sides get, as applied: it grows at once, so no label is ever clipped, but
   * only shrinks once the reservations have been quiet for a moment.  A domain tweening or zooming
   * through shorter labels then settles in one step rather than nudging the plot at each.
   */
  #applied = $state<Padding | null>(null);
  #shrink: ReturnType<typeof setTimeout> | undefined;
  /** The last shrink, until the reservations settle or grow again */
  #shrunk: { from: Padding; to: Padding } | null = null;
  /**
   * A shrink the next measurement undid (ex. a narrower axis gains a tick that pokes back out),
   * not tried again: neither room fits what it lays out, so the labels would flip between the two
   * forever.  The larger one keeps them all in.
   */
  #unstable: { from: Padding; to: Padding } | null = null;
  /**
   * Whether a frame has drawn with the applied room.  Until one has, nothing on screen could
   * nudge, so less room (ex. an axis measuring again once its styles land) applies at once.
   */
  #painted = false;

  /**
   * Reserve `room` past each edge of the plot for what `key` draws there (ex. an axis's tick
   * labels and title), for the `'auto'` sides to make room for.  Reserving again under the same
   * `key` replaces its room; `release()` it once it no longer draws there.
   */
  reserve(key: symbol, room: Padding) {
    const previous = this.#reserved.get(key);
    if (previous && sameRoom(previous, room)) return;
    this.#reserved.set(key, { ...room });
    this.#apply();
  }

  /** Release the room `key` reserved (ex. an axis unmounted or hidden) */
  release(key: symbol) {
    if (this.#reserved.delete(key)) this.#apply();
  }

  #apply() {
    clearTimeout(this.#shrink);
    const reserved = this.#reservedRoom();
    const applied = untrack(() => this.#applied);
    if (!reserved || !applied) {
      this.#applied = reserved;
      this.#shrunk = this.#unstable = null;
      if (reserved && typeof requestAnimationFrame !== 'undefined') {
        this.#painted = false;
        requestAnimationFrame(() => (this.#painted = true));
      }
      return;
    }

    let next = applied;
    const shrunk = this.#shrunk;
    if (SIDES.some((side) => reserved[side] > applied[side])) {
      // Growing back on a side the last shrink took from — that room didn't fit.  Back to the
      // room before it, and don't shrink to it again
      const undone =
        shrunk &&
        SIDES.some(
          (side) => shrunk.to[side] < shrunk.from[side] && reserved[side] > shrunk.to[side]
        );
      if (undone) this.#unstable = shrunk;
      const from = undone ? shrunk.from : applied;
      next = this.#applied = Object.fromEntries(
        SIDES.map((side) => [side, Math.max(from[side], reserved[side])])
      ) as Padding;
      this.#shrunk = null;
    }
    if (SIDES.some((side) => reserved[side] < next[side])) {
      const unstable = this.#unstable;
      if (unstable && sameRoom(unstable.from, next) && sameRoom(unstable.to, reserved)) return;
      if (!this.#painted) {
        this.#shrinkTo(reserved);
        return;
      }
      this.#shrink = setTimeout(() => {
        const room = this.#reservedRoom();
        if (room) this.#shrinkTo(room);
      }, SHRINK_DELAY);
    } else {
      this.#shrunk = null;
    }
  }

  /** Shrink to `room`, noting from what in case the next measurement undoes it */
  #shrinkTo(room: Padding) {
    const from = untrack(() => this.#applied);
    this.#shrunk = from && { from, to: room };
    this.#applied = room;
  }

  /** The most room reserved on each side, or `null` with nothing reserved */
  #reservedRoom(): Padding | null {
    const reserved = [...this.#reserved.values()];
    if (!reserved.length) return null;
    return Object.fromEntries(
      SIDES.map((side) => [side, Math.max(0, ...reserved.map((room) => room[side]))])
    ) as Padding;
  }

  /** The padding, in pixels per side */
  current = $derived.by((): Padding => {
    const props = this.#getProps();
    let paddingProp = props.padding;

    // The padding a chart gets without one: room for its axes and legend (unless radial).
    // When `children` is not set, ChartChildren renders with axis=true by default,
    // so apply matching padding. When `children` IS set (Treemap, Pack, etc.),
    // the user controls layout — only apply padding if axis is explicitly set.
    const hasChartChildrenLayout = !props.children;
    const effectiveAxis = props.axis ?? (hasChartChildrenLayout ? true : false);
    const defaults =
      !props.radial && effectiveAxis
        ? defaultChartPadding({ axis: effectiveAxis as any, legend: props.legend as any })
        : undefined;

    const autoSides = this.autoSides;
    if (autoSides !== NO_SIDES) {
      // Until the axes have measured (and with no axis to, or on the server) an `'auto'` side
      // stands in with the padding it would have had by default
      const applied = this.#applied;
      const sides =
        typeof paddingProp === 'object'
          ? paddingProp
          : ({} as Record<string, PaddingSide | undefined>);
      const resolved = { ...ZERO } as Padding;
      for (const side of SIDES) {
        const value = typeof paddingProp === 'object' ? sides[side] : paddingProp;
        if (!autoSides.includes(side)) {
          resolved[side] = (value as number | undefined) ?? 0;
          continue;
        }
        let auto = applied?.[side] ?? defaults?.[side] ?? 0;
        // The legend sits in the bottom padding below the axis, which no axis reserves — leave it
        // the room `defaultChartPadding` would (all of its bottom, without an `x` axis)
        if (side === 'bottom' && applied && props.legend) {
          auto += defaultChartPadding({ axis: 'y', legend: true })!.bottom;
        }
        resolved[side] = typeof value === 'function' ? value(auto) : auto;
      }
      return resolved;
    } else if (paddingProp == null) {
      paddingProp = defaults;
    }
    paddingProp = paddingProp ?? {};
    if (typeof paddingProp === 'number') {
      return {
        ...ZERO,
        top: paddingProp,
        right: paddingProp,
        bottom: paddingProp,
        left: paddingProp,
      };
    }
    // `'auto'` sides return above
    return { ...ZERO, ...(paddingProp as Partial<Padding>) };
  });
}
