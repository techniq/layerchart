import type { ComponentProps, Snippet } from 'svelte';
import type { HTMLAttributes } from 'svelte/elements';
import type { TimeInterval } from 'd3-time';
import type { HierarchyNode } from 'd3-hierarchy';
import type { SankeyGraph } from '$lib/utils/graph/sankeyLayout.js';

import type { Accessor } from '$lib/utils/common.js';
import type { MotionProp } from '$lib/utils/motion.svelte.js';
import type { FacetOptions } from '$lib/states/facet.svelte.js';
import type { AnyScale, DomainType } from '$lib/utils/scales.svelte.js';
import type {
  BaseRange,
  Nice,
  PaddingArray,
  Without,
  XRangeWithScale,
  YRangeWithScale,
} from '$lib/utils/types.js';
import type { GeoStateProps } from '$lib/states/geo.svelte.js';
import type { ChartViewProp } from '$lib/views/view.js';
import type { BrushDomainType } from '$lib/states/brush.svelte.js';
import type { SeriesLayout } from '$lib/states/series.svelte.js';
import type { ChartState } from '$lib/states/chart.svelte.js';
import type { ChartGroupMemberOptions, ChartGroupState } from '$lib/states/group.svelte.js';

import type TooltipContext from '../tooltip/TooltipContext.svelte';
import type TransformContext from '../TransformContext.svelte';
import type BrushContext from '../BrushContext.svelte';
import type { ChartChildrenProps } from '../ChartChildren/ChartChildren.shared.svelte.js';
import type { SeriesData } from '../charts/types.js';

/** One side of `padding`: pixels, `'auto'` to fit the axes, or a function of what fits */
export type PaddingSide = number | 'auto' | ((auto: number) => number);

export type ChartLazyProp = boolean | { rootMargin?: string; threshold?: number | number[] };

export type ChartResizeDetail = {
  width: number;
  height: number;
  containerWidth: number;
  containerHeight: number;
};

export type PreservedChartConfig<
  T,
  XScale extends AnyScale = AnyScale,
  YScale extends AnyScale = AnyScale,
> = Pick<
  ChartPropsWithoutHTML<T, XScale, YScale>,
  | 'x'
  | 'y'
  | 'z'
  | 'r'
  | 'c'
  | 'x1'
  | 'y1'
  | 'xRange'
  | 'yRange'
  | 'cDomain'
  | 'zDomain'
  | 'xDomain'
  | 'yDomain'
  | 'rDomain'
  | 'x1Domain'
  | 'y1Domain'
  | 'zRange'
  | 'rRange'
  | 'cRange'
  | 'x1Range'
  | 'y1Range'
>;

export type LayerChartInternalMeta = {
  /**
   * The current chart type.
   * The default is `'default'` which is any chart being composed
   * that isn't a "simplified chart".
   */
  type:
    | 'default'
    | 'simplified-area'
    | 'simplified-bar'
    | 'simplified-line'
    | 'simplified-pie'
    | 'simplified-scatter';
};

export type ChartPropsWithoutHTML<
  T,
  XScale extends AnyScale = AnyScale,
  YScale extends AnyScale = AnyScale,
> = {
  /**
   * Whether this chart should be rendered server side
   *
   * @default false
   */
  ssr?: boolean;

  /**
   * Defer building the chart until its container scrolls near the viewport.  The container is
   * laid out immediately (so the page doesn't shift); marks, axes, and interaction contexts are
   * created the first time it intersects, and stay once created.
   *
   * Pass an object to tune the observer — `rootMargin` (default `'200px'`) starts building
   * before the chart is on screen.  Defaults to the `lazy` setting (see `setSettings`).
   *
   * @default false
   */
  lazy?: ChartLazyProp;

  /**
   * Rendered inside the container until the chart is built — while a `lazy` chart waits to come
   * into view, and in its server-rendered markup.  The container is already sized, so `h-full`
   * fills the space the chart will take.
   */
  placeholder?: Snippet;

  /**
   * Whether to allow pointer events via CSS.
   * Set this to `false` to set `pointer-events: none;` on all components, disabling
   * all mouse interactions.
   *
   * @default true
   */
  pointerEvents?: boolean;

  /**
   * Determine the positioning of the wrapper div.
   * Set this to `'absolute'` when you want to stack layers.
   *
   * @default 'relative'
   */
  position?: string;

  /**
   * If `true`, set all scale ranges to `[0, 100]`.
   * Ranges reversed via `xReverse`, `yReverse`, or `rReverse` props will
   * continue to be reversed as usual.
   * @default false
   */
  percentRange?: boolean;

  /**
   * A bindable reference to the root container element.
   */
  ref?: HTMLElement;

  /**
   * If `data` is not a flat array of objects and you want to use any of the scales, set a flat
   * version of the data via the `flatData` prop.
   */
  data?: T[] | readonly T[] | HierarchyNode<T> | SankeyGraph<any, any>;

  /** A flat version of data. */
  flatData?: T[] | readonly T[] | HierarchyNode<T> | SankeyGraph<any, any>;

  x?: Accessor<T>;
  y?: Accessor<T>;
  z?: Accessor<T>;
  r?: Accessor<T>;
  x1?: Accessor<T>;
  y1?: Accessor<T>;
  c?: Accessor<T>;
  /**
   * Split the data into a separate path per distinct value for `Spline` / `Area`.  Only needed when
   * the split isn't the color (`c`, or a `stroke` / `fill` naming a data property).
   */
  g?: Accessor<T>;

  /**
   * Partition the data into a column of panels ("small multiples"), one per distinct value.
   * The `x` / `y` scales stay shared across every panel, so they remain comparable.
   */
  fx?: Accessor<T>;
  /** Partition the data into a row of panels.  Combines with `fx` to form a grid. */
  fy?: Accessor<T>;

  /** Panel order.  Defaults to the distinct `fx` values in the order they appear in the data. */
  fxDomain?: DomainType;
  /** Panel order for `fy`. */
  fyDomain?: DomainType;

  /** Facet layout options */
  facet?: FacetOptions;

  xDomain?: DomainType;
  yDomain?: DomainType;
  zDomain?: DomainType;
  rDomain?: DomainType;
  x1Domain?: DomainType;
  y1Domain?: DomainType;
  cDomain?: DomainType;

  xNice?: Nice;
  yNice?: Nice;
  zNice?: Nice;
  rNice?: Nice;

  xPadding?: PaddingArray;
  yPadding?: PaddingArray;
  zPadding?: PaddingArray;
  rPadding?: PaddingArray;

  xScale?: XScale;
  yScale?: YScale;
  zScale?: AnyScale;
  rScale?: AnyScale;
  x1Scale?: AnyScale;
  y1Scale?: AnyScale;
  cScale?: AnyScale;

  xRange?: BaseRange;
  yRange?: BaseRange;
  zRange?: BaseRange;
  rRange?: BaseRange;
  x1Range?: XRangeWithScale<XScale>;
  y1Range?: YRangeWithScale<YScale>;
  cRange?: string[] | readonly string[];

  xReverse?: boolean;
  yReverse?: boolean;
  zReverse?: boolean;
  rReverse?: boolean;

  xDomainSort?: boolean;
  yDomainSort?: boolean;
  zDomainSort?: boolean;
  rDomainSort?: boolean;

  /**
   * Space between the container and the plot, in pixels — for all sides, or each.
   *
   * `'auto'` sizes it to fit what the axes draw there (tick labels, title).  A function is given
   * that size to adjust, ex. `(auto) => auto + 8` for room beyond it or `(auto) => Math.max(auto, 40)`
   * for a minimum.
   */
  padding?:
    | {
        top?: PaddingSide;
        right?: PaddingSide;
        bottom?: PaddingSide;
        left?: PaddingSide;
      }
    | PaddingSide;

  extents?: {
    x?: [min: number, max: number];
    y?: [min: number, max: number];
    r?: [min: number, max: number];
    z?: [min: number, max: number];
  };

  meta?: Record<string, any>;
  debug?: boolean;
  verbose?: boolean;
  xBaseline?: number | null;
  yBaseline?: number | null;
  xInterval?: TimeInterval | null;
  yInterval?: TimeInterval | null;
  /**
   * The axis values run along, which `seriesLayout` stacks.  Inferred as `x` / `y` from which scale
   * is a band; `'z'` stacks heights on an `isometric` chart.
   */
  valueAxis?: 'x' | 'y' | 'z';
  radial?: boolean;

  /**
   * How the plot is seen: `view={isometric}` draws it as a floor seen at an angle (layers with
   * `ignoreTransform` stay flat), and `view={isometric({ rotate, tilt })}` changes the angle.
   * Defaults to the `view` setting; `null` opts a chart out.
   */
  view?: ChartViewProp | null;

  children?: Snippet<[{ context: ChartState<T, XScale, YScale> }]>;

  context?: ChartState<T, XScale, YScale>;

  geo?: Partial<GeoStateProps>;

  tooltipContext?: Partial<ComponentProps<typeof TooltipContext>> | boolean;

  /**
   * Make the chart keyboard accessible.  The plot area becomes a single tab stop, and once
   * focused the arrow keys move the tooltip between data points (along the position axis) and
   * between series (across it).  See `TooltipContext`'s `keyboard`.
   *
   * On by default for `LineChart`, `AreaChart`, `BarChart`, and `ScatterChart`.  Off for `Chart`,
   * which isn't always cartesian (ex. a map or a treemap).
   * @default false
   */
  keyboard?: boolean;

  transform?: Partial<ComponentProps<typeof TransformContext>> & {
    apply?: {
      rotation?: boolean;
      scale?: boolean;
      translate?: boolean;
    };
    domainExtent?: {
      x?: {
        min?: number | Date | 'data';
        max?: number | Date | 'data';
        minRange?: number;
      };
      y?: {
        min?: number | Date | 'data';
        max?: number | Date | 'data';
        minRange?: number;
      };
    };

    /**
     * The domain to open zoomed to, with `mode: 'domain'` — restoring a saved range, for example.
     *
     * Applied from the first render, unlike calling `context.zoomToBrush()` once mounted, which
     * can only take effect after the chart has painted.
     */
    initialDomain?: {
      x?: BrushDomainType;
      y?: BrushDomainType;
    };
  };

  brush?:
    | (Partial<ComponentProps<typeof BrushContext>> & {
        zoomOnBrush?: boolean;
      })
    | boolean;

  /**
   * Stable identity for this chart, also applied to the root element.  Defaults to an opaque
   * symbol.  Supply one to make the chart comparable from outside — ex. checking
   * `group.pointer.source === 'requests'` to see which chart is driving a `ChartGroup`.
   */
  id?: string;

  /**
   * Synchronize state (ex. the hovered data point) with other charts sharing this group.
   * Defaults to the group provided by an ancestor `<ChartGroup>`, when there is one.
   */
  group?: ChartGroupState;

  /** Per-chart control over which slices this chart publishes to / subscribes from `group` */
  groupOptions?: ChartGroupMemberOptions;

  series?: SeriesData<T, any>[];

  /**
   * How multiple series are arranged.
   *
   * `'auto'` stacks when something names layers to stack — two or more `series`, or an ordinal
   * `c` — and overlaps otherwise, including when the value is an explicit `[start, end]`
   * interval, which is a pair of positions rather than a magnitude.  It stacks about zero, so
   * negative values run the other way and a diverging chart keeps its two sides.
   *
   * `'group'` divides each band by the `x1` / `y1` sub-band, and is never inferred.
   *
   * @default 'auto'
   */
  seriesLayout?: SeriesLayout;

  bandPadding?: number;
  groupPadding?: number;

  onResize?: (e: ChartResizeDetail) => void;

  clip?: boolean;

  motion?: MotionProp;

  ondragstart?: ComponentProps<typeof TransformContext>['ondragstart'];
  ondragend?: ComponentProps<typeof TransformContext>['ondragend'];
  onTransform?: ComponentProps<typeof TransformContext>['onTransform'];

  width?: number;
  height?: number;
} & ChartChildrenProps<T, XScale, YScale>;

export type ChartProps<
  T,
  XScale extends AnyScale = AnyScale,
  YScale extends AnyScale = AnyScale,
> = ChartPropsWithoutHTML<T, XScale, YScale> &
  Without<HTMLAttributes<HTMLDivElement>, ChartPropsWithoutHTML<T, XScale, YScale>>;
