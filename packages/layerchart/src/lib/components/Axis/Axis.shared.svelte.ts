import type { ComponentProps, Snippet } from 'svelte';
import type { SVGAttributes } from 'svelte/elements';

import { extent } from 'd3-array';
import { pointRadial } from 'd3-shape';

import { type FormatType, type FormatConfig, unique, PeriodType } from '@layerstack/utils';
import { clsx } from 'clsx';

import type { Transition, TransitionParams, Without } from '$lib/utils/types.js';
import type { GroupProps } from '../Group/Group.shared.svelte.js';
import type { TextProps } from '../Text/Text.shared.svelte.js';
import type Rule from '../Rule/Rule.svelte';
import { isScaleBand, isScaleUtc } from '$lib/utils/scales.svelte.js';
import { occlude } from '$lib/utils/occlusion.js';
import { getTextRect, getTextStyle } from '$lib/utils/string.js';
import { fontsLoaded } from '$lib/utils/fonts.svelte.js';
import { getChartContext } from '$lib/contexts/chart.js';
import { getLayerIsometric } from '$lib/contexts/isometric.js';
import { getFacetPanel } from '$lib/contexts/facet.js';
import type { ChartState } from '$lib/states/chart.svelte.js';
import { type MotionProp } from '$lib/utils/motion.svelte.js';
import {
  autoTickVals,
  autoTickFormat,
  filterTicksByFormat,
  type TicksConfig,
} from '$lib/utils/ticks.js';

export type AxisPropsWithoutHTML<In extends Transition = Transition> = {
  /**
   * Location of axis.  `'back'` runs along `z` up the back corner of an `isometric` chart's floor.
   */
  placement: 'top' | 'bottom' | 'left' | 'right' | 'angle' | 'radius' | 'back';

  /**
   * The label for the axis.
   *
   * Can either be a string or a snippet to render custom content.
   * The snippet receives spreadable props to apply to the label.
   */
  label?: string | Snippet<[{ props: TextProps }]>;

  /**
   * Location of axis label
   * @default 'middle'
   */
  labelPlacement?: 'start' | 'middle' | 'end';

  /**
   * Props applied to label Text
   */
  labelProps?: Partial<TextProps>;

  /**
   * Draw a rule line. Use Rule component for greater rendering order control
   * @default false
   */
  rule?: boolean | Partial<ComponentProps<typeof Rule>>;

  /**
   * Draw grid lines. Pass props (class, style, stroke, strokeWidth, opacity,
   * dashArray) to forward onto the underlying grid line.
   * @default false
   */
  grid?:
    | boolean
    | (Pick<SVGAttributes<SVGElement>, 'class' | 'style'> & {
        stroke?: string;
        strokeWidth?: number;
        opacity?: number;
        dashArray?: number | number[] | string;
      });

  /**
   * Control the number of ticks
   */
  ticks?: TicksConfig;

  /**
   * Width or height of each tick in pixels (enabling responsive count)
   * @default 80 (top|bottom|angle) or 50 (left|right|radius|back), and 50 for every axis on a chart
   * with a `view` (ex. `isometric`), whose floor's axes neither one runs across
   */
  tickSpacing?: number | null;

  /**
   * Drop ticks whose labels would overlap one already kept, measuring each label at the size
   * it actually renders.
   *
   * `tickSpacing` only picks a tick *count* — it cannot know how wide a formatted label turns
   * out to be, so a long format (`'Wednesday'`, `'$1,234,567'`) still collides at any count
   * that fits the axis.  This measures instead.
   *
   * - `priority`: which ticks win when labels compete. `'end'` (default) keeps the last tick and
   *   walks backwards (the newest value on a time axis); `'start'` keeps the first; `'start-end'`
   *   anchors both ends of the axis and thins what is between them.
   * - `padding`: minimum gap, in pixels, required between two kept labels.
   *
   * @default false
   */
  tickOcclusion?: boolean | { padding?: number; priority?: 'start' | 'end' | 'start-end' };

  /**
   * Whether to render tick labels on multiple lines for additional context
   *
   * @default false
   */
  tickMultiline?: boolean;

  /**
   * Length of the tick line
   * @default 4
   */
  tickLength?: number;

  /**
   * Whether to render tick marks.
   *
   * @default true
   */
  tickMarks?: boolean;

  /**
   * Format tick labels
   */
  format?: FormatType | FormatConfig;

  /**
   * Props to apply to each tick label
   */
  tickLabelProps?: Partial<TextProps>;

  /**
   * A snippet to render your own custom tick label.
   */
  tickLabel?: Snippet<[{ props: TextProps; index: number }]>;

  /**
   * Transition function for entering elements
   * @default defaults to fade if the motion prop is set to tweened
   */
  transitionIn?: In;

  /**
   * Parameters for the transitionIn function
   * @default { easing: cubicIn }
   */
  transitionInParams?: TransitionParams<In>;

  /**
   * Draw in every panel of a faceted chart, rather than only on the grid's outer edge.
   * @default false
   */
  facetAll?: boolean;

  /**
   * Override scale for the axis
   */
  scale?: any;

  /**
   * Domain for the axis, on a copy of `scale` (or the chart's scale for this placement) that keeps
   * its range and type.  Useful for a secondary axis, e.g. `domain={[0, 100]}` on the right.
   */
  domain?: any[];

  /**
   * Stroke color for axis rule, grid lines, and tick marks.
   * Useful for server-side rendering where CSS variables are not available.
   */
  stroke?: string;

  /**
   * Fill color for tick labels and axis label.
   * Useful for server-side rendering where CSS variables are not available.
   */
  fill?: string;

  /**
   * Classes for styling various parts of the axis
   * @default {}
   */
  classes?: {
    root?: string;
    label?: string;
    rule?: string;
    tick?: string;
    tickLabel?: string;
  };

  motion?: MotionProp;
};

export type AxisProps<In extends Transition = Transition> = AxisPropsWithoutHTML<In> &
  Without<GroupProps, AxisPropsWithoutHTML<In>>;

export type AxisTickItem = {
  key: number;
  tick: any;
  tickCoordsX: number;
  tickCoordsY: number;
  radialTickCoordsX: number;
  radialTickCoordsY: number;
  radialTickMarkCoordsX: number;
  radialTickMarkCoordsY: number;
  tickLabelProps: TextProps;
};

/**
 * Reactive state shared by every per-layer Axis variant.
 */
export class AxisState {
  #getProps: () => AxisProps = () => ({}) as AxisProps;

  /**
   * Memoized props — the component's props closure allocates a fresh object
   * (it spreads `rest`), so calling it once per derived meant one allocation
   * per derived per update. Read it once here instead.
   */
  #props: AxisProps = $derived(this.#getProps());

  ctx: ChartState = getChartContext();
  #facetPanel = getFacetPanel();
  #layerIsometric = getLayerIsometric();

  /**
   * Anchors for a `viewport` label hanging off this axis' edge of an `isometric` floor (see
   * `viewportAnchors`), or `undefined` to keep the flat ones.
   */
  #viewportAnchors(viewport: boolean | undefined) {
    const m = this.#layerIsometric();
    if (!viewport || !m) return undefined;
    const outward = {
      top: { x: 0, y: -1 },
      bottom: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 },
    }[this.#props.placement as string];
    return outward ? this.ctx.isometric!.viewportAnchors(m, outward) : undefined;
  }
  /**
   * For `placement="back"`: the floor corner the axis stands on, the lift, and screen offsets on
   * the floor.  `null` without an isometric floor and a `z`.
   */
  back = $derived.by(() => {
    const m = this.#layerIsometric();
    const lift = this.ctx.isometricLift;
    if (!m || !lift || this.ctx.props.z == null) return null;
    const iso = this.ctx.isometric!;
    const corner = iso.floorCorner({ width: this.ctx.width, height: this.ctx.height }, m, 'left');
    const left = iso.screenToFloor(m, { x: -1, y: 0 });
    const up = iso.screenToFloor(m, { x: 0, y: -1 });
    if (!left || !up) return null;
    const raise = (height: number) => ({
      x: corner.x + lift.x * height,
      y: corner.y + lift.y * height,
    });
    return { corner, raise, left, up, top: raise(this.ctx.zDepth) };
  });

  /**
   * Whether to draw at all.  In a faceted chart an axis belongs on the grid's outer edge — a
   * left/radius axis on the leftmost column, a bottom/angle axis on the last row — so interior
   * panels don't redraw the same ticks.  `facetAll` opts back into one per panel.
   */
  visible = $derived.by(() => {
    // Height only stands up off an isometric floor
    if (this.#props.placement === 'back' && !this.back) return false;
    const facet = this.#facetPanel?.();
    if (!facet || this.#props.facetAll) return true;

    switch (this.#props.placement) {
      case 'left':
      case 'radius':
        return facet.left;
      case 'right':
        return facet.right;
      case 'top':
        return facet.top;
      case 'bottom':
      case 'angle':
        return facet.bottom;
    }
    return true;
  });

  constructor(getProps: () => AxisProps) {
    this.#getProps = getProps;
    this.ctx.registerComponent({ name: 'Axis', kind: 'composite-mark' });

    // Reserve the room this axis needs in the chart's `'auto'` padding.  Pushed rather than read:
    // the labels depend on the plot size the padding decides, so as a derived it'd be a cycle
    const key = Symbol('Axis');
    $effect.pre(() => {
      const room = this.autoPaddingOverflow;
      if (room) this.ctx.paddingState.reserve(key, room);
      else this.ctx.paddingState.release(key);
    });
    $effect.pre(() => () => this.ctx.paddingState.release(key));

    // Styles a component injects itself (`css: 'injected'`, as Vite's dev server pre-bundles
    // layerchart) land in an effect, after the labels first measure — measure again once they have
    $effect(() => {
      this.#mounted = true;
    });
  }

  /** Whether this axis has mounted, and with it any styles its components inject */
  #mounted = $state(false);

  /**
   * How far this axis draws past each edge of the plot — its tick labels, and a title pinned to
   * that edge — when the chart has an `'auto'` padding side to fit it to.  `null` otherwise, so
   * a chart without one doesn't measure.
   */
  autoPaddingOverflow = $derived.by(() => {
    const placement = this.#props.placement;
    if (this.ctx.paddingState.autoSides.length === 0) return null;
    if (!['top', 'right', 'bottom', 'left'].includes(placement)) return null;
    if (this.ctx.view || this.ctx.props.radial || !this.visible) return null;

    const width = this.ctx.width;
    const height = this.ctx.height;
    const overflow = { top: 0, right: 0, bottom: 0, left: 0 };

    // In the font the labels render in, as `tickOcclusion` measures them
    const tickStyle = this.#tickLabelStyle;
    for (const item of this.tickItems) {
      const rect = this.#tickLabelRect(item.tickLabelProps, tickStyle);
      overflow.left = Math.max(overflow.left, -rect.x);
      overflow.top = Math.max(overflow.top, -rect.y);
      overflow.right = Math.max(overflow.right, rect.x + rect.width - width);
      overflow.bottom = Math.max(overflow.bottom, rect.y + rect.height - height);
    }

    // The title sits against the padding's outer edge, so it needs its thickness on top of the
    // tick labels rather than measuring where it is (it moves with the padding)
    const title = this.resolvedLabelProps;
    if (title.value) {
      const { labelPlacement = 'middle' } = this.#props;
      const rect = getTextRect(String(title.value), 0, 0, {
        style: this.#titleStyle,
        fontSize: Number.parseFloat(String(title.fontSize ?? 10)) || 10,
        rotate: Number(title.rotate) || 0,
      });
      const gap = 4;
      if (this.orientation === 'vertical' && labelPlacement !== 'middle') {
        overflow[labelPlacement === 'start' ? 'top' : 'bottom'] += rect.height + gap;
      } else {
        const side = placement as 'top' | 'right' | 'bottom' | 'left';
        overflow[side] += (this.orientation === 'vertical' ? rect.width : rect.height) + gap;
      }
    }

    // Labels are measured as `fontSize` tall, a little shy of the box text renders with, and flush
    // against the container they'd look clipped anyway — so leave a sliver past them
    const fit = (value: number) => (value > 0 ? Math.ceil(value + 2) : 0);
    return {
      top: fit(overflow.top),
      right: fit(overflow.right),
      bottom: fit(overflow.bottom),
      left: fit(overflow.left),
    };
  });

  /** The class every tick label renders with */
  #tickLabelClass = $derived(
    clsx('lc-axis-tick-label', this.#props.classes?.tickLabel, this.#props.tickLabelProps?.class)
  );
  #tickLabelFontSize = $derived(this.#props.tickLabelProps?.fontSize);
  #titleClass = $derived(
    clsx('lc-axis-label', this.#props.classes?.label, this.#props.labelProps?.class)
  );
  #titleFontSize = $derived(this.#props.labelProps?.fontSize);

  /**
   * The fonts the tick labels and title render in — a class (ex. `text-sm`), or what they inherit
   * from the chart — for measuring them.  Asked of the page once, not on every tick change (ex.
   * each frame of a zoom): they read only what decides the font — the class and size (as strings,
   * which stop at an unchanged value where `props` would not), the chart's width (a responsive
   * class), web fonts loading, and styles injected on mount.
   */
  #tickLabelStyle = $derived.by(() => {
    fontsLoaded();
    this.ctx.containerWidth;
    this.#mounted;
    // `<Text>` adds `lc-text` to what it draws, so CSS sizing chart text by it (ex. `.lc-text {
    // font-size: 12px }`) reaches the labels — the probe needs it too
    return getTextStyle(
      this.ctx.containerRef,
      clsx('lc-text', this.#tickLabelClass),
      this.#tickLabelFontSize
    );
  });
  #titleStyle = $derived.by(() => {
    fontsLoaded();
    this.ctx.containerWidth;
    this.#mounted;
    return getTextStyle(
      this.ctx.containerRef,
      clsx('lc-text', this.#titleClass),
      this.#titleFontSize
    );
  });

  // --- Derived from placement ---

  orientation = $derived.by(() => {
    const placement = this.#props.placement;
    if (placement === 'back') return 'back';
    return placement === 'angle'
      ? 'angle'
      : placement === 'radius'
        ? 'radius'
        : ['top', 'bottom'].includes(placement)
          ? 'horizontal'
          : 'vertical';
  });

  scale = $derived.by(() => {
    const scale =
      this.#props.scale ??
      (this.orientation === 'back'
        ? this.ctx.zScale
        : ['horizontal', 'angle'].includes(this.orientation)
          ? this.ctx.xScale
          : this.ctx.yScale);
    const domain = this.#props.domain;
    return domain && scale ? scale.copy().domain(domain) : scale;
  });

  interval = $derived(
    this.orientation === 'back'
      ? null
      : ['horizontal', 'angle'].includes(this.orientation)
        ? this.ctx.xInterval
        : this.ctx.yInterval
  );

  defaultTickSpacing = $derived.by(() => {
    const placement = this.#props.placement;
    // Turned, either of the floor's axes can run across the screen, so neither gets wider spacing
    if (this.ctx.view) return 50;
    return ['top', 'bottom', 'angle'].includes(placement)
      ? 80
      : ['left', 'right', 'radius', 'back'].includes(placement)
        ? 50
        : undefined;
  });

  tickSpacing = $derived.by(() => {
    const tickSpacingProp = this.#props.tickSpacing;
    if (tickSpacingProp !== undefined) return tickSpacingProp;
    if (isScaleBand(this.scale) && this.interval == null) return null;
    return this.defaultTickSpacing;
  });

  resolvedFormat = $derived.by(() => {
    const format = this.#props.format;
    if (format !== undefined) return format;

    if (this.ctx.series.stackLayout === 'stackExpand') {
      const isValueAxis =
        (this.ctx.valueAxis === 'x' && ['horizontal', 'angle'].includes(this.orientation)) ||
        (this.ctx.valueAxis === 'y' && ['vertical', 'radius'].includes(this.orientation));
      if (isValueAxis) {
        return 'percentRound';
      }
    }

    return undefined;
  });

  xRangeMinMax = $derived(extent<number>(this.ctx.xRange) as [number, number]);
  yRangeMinMax = $derived(extent<number>(this.ctx.yRange) as [number, number]);

  ctxSize = $derived.by(() => {
    if (this.orientation === 'vertical') return this.ctx.height;
    if (this.orientation === 'horizontal') return this.ctx.width;
    if (this.orientation === 'radius') return this.ctx.height / 2;
    if (this.orientation === 'back') return this.ctx.zDepth;
    if (this.orientation === 'angle') {
      // The arc the labels run around, so the ticks don't change with the chart's width
      const [a0, a1] = this.xRangeMinMax;
      const outerRadius = Math.max(...this.yRangeMinMax.map(Math.abs));
      const arc = Math.abs(a1 - a0) * outerRadius;
      return Number.isFinite(arc) && arc > 0 ? arc : null;
    }
    return null;
  });

  // For band scales with domain-mode transform, scale up effective size by the zoom factor
  // so that more tick labels appear as bands get wider when zoomed in
  effectiveSize = $derived.by(() => {
    if (!this.ctxSize) return this.ctxSize;
    const ts = this.ctx.transformState;
    if (ts?.mode === 'domain' && isScaleBand(this.scale) && ts.scale > 1) {
      return this.ctxSize * ts.scale;
    }
    return this.ctxSize;
  });

  tickCount = $derived.by(() => {
    const ticks = this.#props.ticks;
    if (typeof ticks === 'number') return ticks;
    if (this.tickSpacing && this.effectiveSize)
      return Math.round(this.effectiveSize / this.tickSpacing);
    return undefined;
  });

  formatCount = $derived.by(() => {
    const ticks = this.#props.ticks;
    if (typeof ticks === 'number') return ticks;
    if (this.defaultTickSpacing && this.effectiveSize)
      return Math.round(this.effectiveSize / this.defaultTickSpacing);
    return undefined;
  });

  tickVals = $derived.by(() => {
    const ticks = this.#props.ticks;
    let tickVals = autoTickVals(this.scale, ticks, this.tickCount);

    if (this.interval != null) {
      // Ticks are centered in their interval (such as for bar charts), so one on the domain's end
      // would label a bar past the last.  A coarser tick inside the domain — a month on a daily
      // interval — still labels a bar, so keep it.
      const last = tickVals[tickVals.length - 1];
      const domainEnd = this.scale.domain()[1];
      if (last != null && +last >= +domainEnd) tickVals.pop();
    }

    // Filter to the boundary implied by the format, matching the scale's own (local vs UTC)
    // day/hour/... boundaries — see `filterTicksByFormat`.
    tickVals = filterTicksByFormat(tickVals, this.resolvedFormat, { utc: isScaleUtc(this.scale) });

    return unique(tickVals);
  });

  tickFormat = $derived.by(() =>
    autoTickFormat({
      scale: this.scale,
      ticks: this.#props.ticks,
      count: this.formatCount,
      formatType: this.resolvedFormat,
      multiline: this.#props.tickMultiline ?? false,
      placement: this.#props.placement,
    })
  );

  getCoords(tick: any): { x: number; y: number } {
    const placement = this.#props.placement;
    const scale = this.scale;
    switch (placement) {
      case 'top':
      case 'bottom':
        return {
          x:
            scale(tick) +
            (isScaleBand(scale)
              ? scale.bandwidth() / 2
              : this.ctx.xInterval
                ? (scale(this.ctx.xInterval.offset(tick)) - scale(tick)) / 2
                : 0),
          y: placement === 'top' ? this.yRangeMinMax[0] : this.yRangeMinMax[1],
        };

      case 'left':
      case 'right':
        return {
          x: placement === 'left' ? this.xRangeMinMax[0] : this.xRangeMinMax[1],
          y:
            scale(tick) +
            (isScaleBand(scale)
              ? scale.bandwidth() / 2
              : this.ctx.yInterval
                ? (scale(this.ctx.yInterval.offset(tick)) - scale(tick)) / 2
                : 0),
        };

      case 'angle':
        return {
          x: scale(tick),
          y: this.yRangeMinMax[1],
        };

      case 'radius':
        return {
          x: this.xRangeMinMax[0],
          y: scale(tick) + (isScaleBand(scale) ? scale.bandwidth() / 2 : 0),
        };

      case 'back':
        return this.back ? this.back.raise(scale(tick)) : { x: 0, y: 0 };
    }
    return { x: 0, y: 0 };
  }

  getDefaultTickLabelProps(tick: any): Partial<TextProps> {
    const { placement, tickLength = 4 } = this.#props;
    // Cap-height anchoring (`verticalAnchor` start/end, see Text `startDy`) places the label
    // edge exactly `tickLength` from the axis, leaving no gap to the tick. Add a little padding
    // above/below so the label clears the tick — matching the `left`/`right` visual, whose
    // horizontal `textAnchor` already sits a comfortable distance out.
    const labelPadding = 2;
    switch (placement) {
      case 'top':
        return {
          textAnchor: 'middle',
          verticalAnchor: 'end',
          dy: -(tickLength + labelPadding),
        };

      case 'bottom':
        return {
          textAnchor: 'middle',
          verticalAnchor: 'start',
          dy: tickLength + labelPadding,
        };

      case 'left':
        return {
          textAnchor: 'end',
          verticalAnchor: 'middle',
          dx: -tickLength,
        };

      case 'right':
        return {
          textAnchor: 'start',
          verticalAnchor: 'middle',
          dx: tickLength,
        };

      case 'angle': {
        const xValue = this.scale(tick);
        return {
          textAnchor:
            xValue === 0 ||
            Math.abs(xValue - Math.PI) < 0.01 ||
            Math.abs(xValue - Math.PI * 2) < 0.01
              ? 'middle'
              : xValue > Math.PI
                ? 'end'
                : 'start',
          verticalAnchor: 'middle',
          dx: Math.sin(xValue) * tickLength,
          dy: -Math.cos(xValue) * (tickLength + 4),
        };
      }

      case 'radius':
        return {
          textAnchor: 'middle',
          verticalAnchor: 'middle',
          dx: 2,
        };

      case 'back': {
        // Left of the edge on screen, however the floor is turned
        const gap = tickLength + labelPadding;
        return {
          textAnchor: 'end',
          verticalAnchor: 'middle',
          dx: (this.back?.left.x ?? 0) * gap,
          dy: (this.back?.left.y ?? 0) * gap,
          viewport: true,
        };
      }
    }
    return {};
  }

  resolvedLabelX = $derived.by(() => {
    const { placement, labelPlacement = 'middle' } = this.#props;
    if (placement === 'left' || (this.orientation === 'horizontal' && labelPlacement === 'start')) {
      return -this.ctx.padding.left;
    } else if (
      placement === 'right' ||
      (this.orientation === 'horizontal' && labelPlacement === 'end')
    ) {
      return this.ctx.width + this.ctx.padding.right;
    }
    return this.ctx.width / 2;
  });

  resolvedLabelY = $derived.by(() => {
    const { placement, labelPlacement = 'middle' } = this.#props;
    if (placement === 'top' || (this.orientation === 'vertical' && labelPlacement === 'start')) {
      return -this.ctx.padding.top;
    } else if (this.orientation === 'vertical' && labelPlacement === 'middle') {
      return this.ctx.height / 2;
    } else if (placement === 'bottom' || labelPlacement === 'end') {
      return this.ctx.height + this.ctx.padding.bottom;
    }
    return '0';
  });

  resolvedLabelTextAnchor = $derived.by(() => {
    const { placement, labelPlacement = 'middle' } = this.#props;
    if (labelPlacement === 'middle') return 'middle';
    if (placement === 'right' || (this.orientation === 'horizontal' && labelPlacement === 'end'))
      return 'end';
    return 'start';
  });

  resolvedLabelVerticalAnchor = $derived.by(() => {
    const { placement, labelPlacement = 'middle' } = this.#props;
    if (
      placement === 'top' ||
      (this.orientation === 'vertical' && labelPlacement === 'start') ||
      (placement === 'left' && labelPlacement === 'middle')
    ) {
      return 'start';
    }
    return 'end';
  });

  resolvedLabelProps = $derived.by(() => {
    const {
      label = '',
      labelPlacement = 'middle',
      labelProps,
      stroke,
      fill,
      classes = {},
    } = this.#props;
    const anchors = this.#viewportAnchors(labelProps?.viewport);

    // Atop the edge, facing the viewer
    if (this.back && this.#props.placement === 'back') {
      const gap = 8;
      return {
        value: typeof label === 'function' ? '' : label,
        x: this.back.top.x + this.back.up.x * gap,
        y: this.back.top.y + this.back.up.y * gap,
        textAnchor: 'middle',
        verticalAnchor: 'end',
        viewport: true,
        capHeight: '7px',
        lineHeight: '11px',
        fill,
        stroke,
        ...labelProps,
        class: clsx('lc-axis-label', classes.label, labelProps?.class),
      } as TextProps;
    }

    return {
      value: typeof label === 'function' ? '' : label,
      x: this.resolvedLabelX,
      y: this.resolvedLabelY,
      textAnchor: this.resolvedLabelTextAnchor,
      verticalAnchor: this.resolvedLabelVerticalAnchor,
      // Facing the viewer, a title reads left to right like the tick labels
      rotate: !anchors && this.orientation === 'vertical' && labelPlacement === 'middle' ? -90 : 0,
      ...anchors,
      capHeight: '7px',
      lineHeight: '11px',
      fill,
      stroke,
      ...labelProps,
      class: clsx('lc-axis-label', classes.label, labelProps?.class),
    } as TextProps;
  });

  /**
   * Box each tick label occupies once rendered, for `tickOcclusion`.
   *
   * Measured with the same metrics `<Text>` draws with, anchored the way
   * `getDefaultTickLabelProps()` anchors it.  Rotation matters: an angled label is what makes
   * long categories fit in the first place, and measuring it flat would keep dropping ticks that
   * now have room.
   */
  #tickLabelRect(labelProps: TextProps, style?: Partial<CSSStyleDeclaration>) {
    const value = labelProps.value;
    const lines = (Array.isArray(value) ? value : [value]).filter(Boolean).map(String);

    return getTextRect(lines, Number(labelProps.x) || 0, Number(labelProps.y) || 0, {
      style,
      textAnchor: labelProps.textAnchor as 'start' | 'middle' | 'end',
      verticalAnchor: labelProps.verticalAnchor as 'start' | 'middle' | 'end',
      fontSize: Number.parseFloat(String(labelProps.fontSize ?? 10)) || 10,
      dx: Number(labelProps.dx) || 0,
      dy: Number(labelProps.dy) || 0,
      rotate: Number(labelProps.rotate) || 0,
    });
  }

  /**
   * Ticks whose labels fit, in axis order.
   *
   * `occlude()` returns what it kept in *priority* order, so the result is put back into tick
   * order before rendering — otherwise the `{#each}` key order would jump around on resize.
   */
  #occludeTickItems(items: AxisTickItem[]): AxisTickItem[] {
    const config = this.#props.tickOcclusion;
    if (!config || items.length <= 1) return items;

    const { padding = 4, priority = 'end' } = config === true ? {} : config;

    const order = new Map(items.map((item, index) => [item, index]));
    const last = items.length - 1;

    /**
     * `occlude()` places the highest priority first, so ranking by index makes the last tick win
     * (`'end'`) and negating it makes the first win (`'start'`).
     *
     * `'start-end'` lifts both ends above every interior tick — `items.length` clears the whole
     * index range — and thins what is left between them from the end inwards.
     */
    function rank(item: AxisTickItem) {
      const index = order.get(item)!;
      if (priority === 'start') return -index;
      if (priority === 'start-end' && (index === 0 || index === last)) return items.length;
      return index;
    }

    const style = this.#tickLabelStyle;
    const kept = occlude(items, (item) => this.#tickLabelRect(item.tickLabelProps, style), {
      priority: rank,
      padding,
    });

    return kept.sort((a, b) => order.get(a)! - order.get(b)!);
  }

  tickItems = $derived.by<AxisTickItem[]>(() => {
    const { motion, stroke, fill, tickLabelProps } = this.#props;
    const items = this.tickVals.map((tick, index) => {
      const tickCoords = this.getCoords(tick);
      const [radialTickCoordsX, radialTickCoordsY] = pointRadial(tickCoords.x, tickCoords.y);
      const [radialTickMarkCoordsX, radialTickMarkCoordsY] = pointRadial(
        tickCoords.x,
        tickCoords.y + (this.#props.tickLength ?? 4)
      );
      const labelProps: TextProps = {
        x: this.orientation === 'angle' ? radialTickCoordsX : tickCoords.x,
        y: this.orientation === 'angle' ? radialTickCoordsY : tickCoords.y,
        value: this.tickFormat(tick, index),
        ...this.getDefaultTickLabelProps(tick),
        ...this.#viewportAnchors(tickLabelProps?.viewport),
        motion,
        capHeight: '7px',
        lineHeight: '11px',
        fill,
        stroke,
        ...tickLabelProps,
        class: this.#tickLabelClass,
      } as TextProps;

      return {
        key: tick.valueOf(),
        tick,
        tickCoordsX: tickCoords.x,
        tickCoordsY: tickCoords.y,
        radialTickCoordsX,
        radialTickCoordsY,
        radialTickMarkCoordsX,
        radialTickMarkCoordsY,
        tickLabelProps: labelProps,
      };
    });

    return this.#occludeTickItems(items);
  });
}
