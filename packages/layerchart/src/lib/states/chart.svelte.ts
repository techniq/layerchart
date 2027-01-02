import { createContext, untrack } from 'svelte';
import { scaleBand, scaleOrdinal, scaleSqrt, scaleTime } from 'd3-scale';
import { extent, max, min } from 'd3-array';
import { unique } from '@layerstack/utils';
import type { ComponentRender } from '$lib/contexts/canvas.js';
import { getCanvasContext } from '$lib/contexts/canvas.js';

import type { AnyScale, DomainType } from '$lib/utils/scales.svelte.js';
import {
  autoScale,
  createScale,
  getRange,
  isScaleBand,
  isScaleTime,
  makeAccessor,
} from '$lib/utils/scales.svelte.js';
import type { ChartPropsWithoutHTML } from '$lib/components/Chart/Chart.svelte';
import type { Extents, PaddingArray } from '$lib/utils/types.js';
import { accessor, chartDataArray, type Accessor } from '$lib/utils/common.js';
import { colorPropDataKey, resolveDataProp, type DataProp } from '$lib/utils/dataProp.js';
import { filterObject } from '$lib/utils/filterObject.js';
import { calcDomain, calcScaleExtents, createGetter, createChartScale } from '$lib/utils/chart.js';
import { domainAxis, type DomainAxis } from '$lib/utils/domainAxis.js';
import { printDebug } from '$lib/utils/debug.js';
import {
  multiplyMatrix,
  ISOMETRIC_TILT,
  type AffineMatrix,
  type IsometricOptions,
} from '$lib/utils/isometric.js';
import { resolveView } from '$lib/views/view.js';
import { CAMERA_ANGLES } from '$lib/views/camera.js';

import { getFacetPanel } from '$lib/contexts/facet.js';
import { defaultSettings, type Settings } from './settings.svelte.js';
import { GeoState } from './geo.svelte.js';
import { FacetState, facetKey } from './facet.svelte.js';
import type { TransformState } from './transform.svelte.js';
import { SiblingOrder } from '$lib/utils/siblingOrder.svelte.js';
import {
  fitView,
  resolveInitialView,
  type TransformFitOptions,
  type TransformView,
} from '$lib/utils/transformFit.js';
import type { TooltipState } from './tooltip.svelte.js';
import type { BrushDomainType, BrushState } from './brush.svelte.js';
import { SeriesState, type SeriesLayout, type StackLayout } from './series.svelte.js';
import { PaddingState } from './padding.svelte.js';
import type { SeriesData } from '$lib/components/charts/types.js';
import { createControlledMotion, parseMotionProp } from '$lib/utils/motion.svelte.js';

/** Stable empty array to avoid creating new [] references on each reactive update */
const EMPTY_SERIES: any[] = [];

interface ScaleEntry {
  scale: AnyScale;
  sort?: boolean;
}

/** Information a mark registers with the chart for domain/series calculation */
export interface MarkInfo {
  /** The mark's own data array (if overriding chart data) */
  data?: any[];
  /** x accessor override */
  x?: Accessor;
  /** y accessor override */
  y?: Accessor;
  /** Series key for this mark */
  seriesKey?: string;
  /** Color for legend/tooltip */
  color?: string;
  /** Label for legend/tooltip */
  label?: string;
  /**
   * The `[min, max]` of the heights this mark draws from values of its own (ex. a surface's grid),
   * folded into an automatic `zDomain`.
   */
  zExtent?: [number, number];
  /**
   * Whether this mark reads `SeriesState.getStackAccessors()` rather than the raw accessor — a
   * stack-aware mark type with no explicit value accessor overriding it.  A `Points` placing
   * labels at its own `y` says `false`.
   *
   * Only what this covers *and* names a layer belongs in a stacked domain, which is the rest of
   * the mark's own guard and depends on chart state — see `#drawsStack`.  A `Spline` drawn over
   * stacked bars keeps its own values and has to fit beside them.
   */
  stacks?: boolean;
}

export type NodeKind = 'group' | 'mark' | 'composite-mark';

/** A view's turn and tip (`isometric`, `perspective`, `orthographic`) */
type ViewAngles = { rotate: number; tilt: number };

export interface ComponentNode {
  id: symbol;
  kind: NodeKind;
  name: string;
  parent: ComponentNode | null;
  children: ComponentNode[];
  /** Canvas render info — only present for components that render on canvas */
  canvasRender?: ComponentRender;
  /** Whether this node has a composite-mark ancestor (computed on creation) */
  insideCompositeMark: boolean;
  /** Paint children on canvas back to front by their `depth`, rather than in mount order */
  paintByDepth?: boolean;
  /** Where it's declared among its siblings (see `SiblingOrder`) */
  order?: number;
  /** Its `children` are out of declaration order: one mounted after the others (see `paintOrder`) */
  reordered?: boolean;
}

const siblingOrders = new WeakMap<ComponentNode, SiblingOrder>();

export interface RegisterComponentOptions<T extends Element = Element> {
  /** Display name for the node (used for debugging) */
  name: string;
  /** The type of node */
  kind: NodeKind;
  /** Canvas render info. When provided, sets up dependency tracking and cleanup automatically. */
  canvasRender?: ComponentRender<T>;
  /**
   * Mark info getter for chart domain/series calculation.
   * When provided and not inside a composite mark, automatically registered reactively.
   */
  markInfo?: () => MarkInfo;
  /**
   * Paint children on canvas back to front by the `depth` they report (see `ComponentRender`),
   * for a mark drawing its items keyed, in depth order, on an isometric floor
   */
  paintByDepth?: boolean;
}

/** Svelte context key for tracking the nearest parent ComponentNode. */
const [_getParentNode, _setParentNode, _hasParentNode] = createContext<ComponentNode>();

/** Mark info is "empty" when none of the fields the chart uses for series /
 * domain inference are populated. Pixel-mode primitives produce empty info
 * since they have no string/function accessors and no own data. */
/** The grid's first panel — the one that registers marks on every panel's behalf */
function isFirstPanel(facet: { column: number; row: number }) {
  return facet.column === 0 && facet.row === 0;
}

function isEmptyMarkInfo(info: MarkInfo): boolean {
  // Every field rather than a list to keep in sync — setting any of them is a mark telling the
  // chart something about its series or domain, and a field added to `MarkInfo` later counts
  // without having to remember this function.  `stacks` is the one that caught us out: a bare
  // `<Bars />` reading the chart's own data and colour names none of the other fields, but the
  // domain still has to know something on the chart draws the stack.
  //
  // Falsy rather than `!= null`, so `stacks: false` reads as "nothing to say" — which also means
  // a meaningful `0` would need its own case here.
  return Object.values(info).every((value) => !value);
}

/** `padding` in pixels scaled by `k`, as is when `k` is `1` */
function scaleFloorPadding(padding: PaddingArray | undefined, k: number) {
  return k === 1 || !padding ? padding : padding.map((p) => p * k);
}

/**
 * One axis of {@link transformForBrush}: the scale bringing `from` to `to` into view, and the
 * translate doing so at a given scale
 */
function zoomForAxis(domain: any[], axis: DomainAxis | null, size: number, from: any, to: any) {
  if (from == null || to == null) return undefined;

  if (!axis) {
    // Categorical: the selection is a run of the domain, measured in indices
    const indexOf = (value: any) => domain.findIndex((d) => d === value || +d === +value);
    const start = indexOf(from);
    const selected = indexOf(to) + 1 - start;
    if (start < 0 || selected <= 0) return undefined;
    return {
      scale: domain.length / selected,
      translateAt: (scale: number) => (-start / domain.length) * size * scale,
    };
  }

  const start = axis.position(from);
  const selected = axis.position(to) - start;
  if (!(selected > 0)) return undefined;
  const scale = (axis.end - axis.start) / selected;
  return {
    // (Exactly 1 for the whole domain, which is what tells a chart that isn't zoomed)
    scale: Math.abs(scale - 1) < 1e-9 ? 1 : scale,
    translateAt: (scale: number) => axis.start - start * scale,
  };
}

type BrushedAxis = { domain: any[]; axis: DomainAxis | null; size: number };

/**
 * The scale that brings `brush` into view, and the translate to go with it (at that scale, or the
 * one it's held to), given each axis with its whole domain in view.
 *
 * Pure, so the same maths serves `zoomToBrush()` and the initial transform a chart renders with
 * before `TransformContext` has loaded.
 */
function transformForBrush(
  brush: { x: BrushDomainType; y: BrushDomainType },
  axis: 'x' | 'y' | 'both',
  base: { x: BrushedAxis; y: BrushedAxis }
) {
  // Only an x (or both) selection sets the scale, as it always has
  if (axis !== 'x' && axis !== 'both') return undefined;

  const x = zoomForAxis(base.x.domain, base.x.axis, base.x.size, brush.x[0], brush.x[1]);
  if (!x) return undefined;
  const y =
    axis === 'both'
      ? zoomForAxis(base.y.domain, base.y.axis, base.y.size, brush.y[0], brush.y[1])
      : undefined;

  return {
    scale: x.scale,
    translateAt: (scale: number) => ({ x: x.translateAt(scale), y: y?.translateAt(scale) ?? 0 }),
  };
}

export class ChartState<
  TData = any,
  XScale extends AnyScale = AnyScale,
  YScale extends AnyScale = AnyScale,
> {
  /**
   * Stable identity for this chart instance.  Used to attribute state changes to their
   * originating chart (ex. so a chart can ignore the echo of its own update when synchronized
   * with others).
   *
   * Defaults to an opaque symbol.  Pass `id` to `Chart` to supply your own, which makes the
   * identity comparable from outside — ex. `group.pointer.source === 'requests'` to tell which
   * chart in a group is currently driving it.
   */
  readonly id: string | symbol;

  // The `$props()` proxy from the host component. Reads on `this.props.X` go
  // straight through to the underlying reactive prop — no spread / no derived
  // wrapper needed.
  props!: ChartPropsWithoutHTML<TData, XScale, YScale>;

  /**
   * Domain this chart zoomed to from its own brush (`zoomOnBrush`), which takes precedence over
   * `props.xDomain` / `props.yDomain`.  Set by `Chart` on brush end.
   */
  brushXDomain = $state<BrushDomainType | undefined>();
  brushYDomain = $state<BrushDomainType | undefined>();

  /**
   * Domain shared by a chart group, applied only when nothing more specific is set.  This chart's
   * own brush zoom wins (it is direct interaction), and so does an explicitly supplied
   * `props.xDomain` — a sibling chart must not silently override a domain the app controls.
   *
   * Written by `ChartGroupState`'s `connect`; not intended to be set directly.
   */
  groupXDomain = $state<BrushDomainType | undefined>();
  groupYDomain = $state<BrushDomainType | undefined>();

  // State / contexts
  geoState: GeoState;
  transformState = $state<TransformState>(null!);
  /** A `zoomToBrush()` that arrived before `transformState` existed, standing in until it does */
  #initialZoom = $state<
    { brush: { x: BrushDomainType; y: BrushDomainType }; axis: 'x' | 'y' | 'both' } | undefined
  >();
  /**
   * Pan / zoom set on `transform` before `transformState` existed (ex. by an effect as the chart
   * mounted), painted meanwhile and taken up by `TransformContext` once it loads
   */
  #pendingTransform = $state.raw<Partial<TransformView> | null>(null);
  /**
   * Calls made on `transform` before `transformState` existed that only it can work out (ex.
   * `zoomTo()` with GeoJSON), and any after them, to make in order once it does
   */
  #pendingCalls: ((transform: TransformState) => void)[] = [];
  /** Stands in for `transformState` on a chart with a `transform`, until it loads */
  #placeholderTransform: TransformState | undefined;
  tooltipState = $state<TooltipState>(null!);
  brushState = $state<BrushState>(null!);
  // TODO: handle TComponent
  seriesState: SeriesState<TData, any>;

  // Container dimensions
  _containerWidth = $state(100);
  _containerHeight = $state(100);

  // Mount state
  isMounted = $state(false);

  /**
   * Whether the container has been measured, so the scales describe the real layout rather than
   * the placeholder above.
   *
   * Marks read the scales as they are *constructed* — a motion baseline, an initial position — and
   * those reads happen once. Building them against the placeholder leaves a mark animating out of
   * a 100×100 corner instead of the layout it belongs to, so `Chart` holds its subtree back until
   * this is true.
   */
  isMeasured = $state(false);

  // Mark registration — marks register stable MarkInfo snapshots on mount for
  // domain/series calculation. Snapshots are updated via $effect (not $derived)
  // in registerComponent, so reads here never create circular derived refs.
  // Composite marks set insideCompositeMark context so child marks skip registration.
  //
  // Use a plain array + reactive version counter instead of $state<array> so that
  // registerMark() never reads $state during execution. If it did (e.g. spreading
  // a $state array), calling registerMark() from a $effect would subscribe that
  // effect to _markInfos changes, then the effect's own write would trigger it to
  // re-run → infinite loop.
  private _markInfosRaw: Array<{ _id: number; info: MarkInfo }> = [];
  private _markInfosVersion = $state(0);
  /** Bumped by marks registered from components; only the effect that coalesces them reads it */
  private _markInfosPending = $state(0);
  private _nextMarkId = 0;

  /** Reactive accessor — reads _markInfosVersion to create a reactive dependency,
   * returns the plain array so items are never wrapped in Svelte proxies.
   *
   * When a geo projection is active, strips x/y/data from mark info — those
   * values are geographic coordinates handled by the projection, not xScale/yScale.
   * seriesKey/color/label are preserved so marks can still contribute to legends. */
  private get _markInfos() {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this._markInfosVersion;
    if (this.geoState.props.projection) {
      return this._markInfosRaw.map(({ _id, info }) => ({
        _id,
        info: {
          seriesKey: info.seriesKey,
          color: info.color,
          label: info.label,
          // Heights aren't projected, so a map's marks still widen the `z` domain
          zExtent: info.zExtent,
        } as MarkInfo,
      }));
    }
    return this._markInfosRaw;
  }

  /**
   * Register a mark with the chart. The MarkInfo snapshot is stored directly
   * (not inside $derived) so chart deriveds can read _markInfos without creating
   * circular references. Returns a cleanup function to call on unmount.
   *
   * For use in tests or synchronous contexts. In components, use `registerComponent` with `markInfo`.
   */
  registerMark(info: MarkInfo): () => void {
    return this._addMark(info, () => this._markInfosVersion++);
  }

  private _addMark(info: MarkInfo, changed: () => void): () => void {
    const id = ++this._nextMarkId;
    this._markInfosRaw.push({ _id: id, info });
    changed();
    return () => {
      const idx = this._markInfosRaw.findIndex((r) => r._id === id);
      if (idx !== -1) this._markInfosRaw.splice(idx, 1);
      changed();
    };
  }

  /**
   * Register a component tree node. Call at the top level of a component's <script> block.
   * Sets self as context for children, handles canvas deps/cleanup, and mark registration.
   */
  registerComponent<T extends Element = Element>(
    options: RegisterComponentOptions<T>
  ): ComponentNode {
    const { name, kind, canvasRender, markInfo, paintByDepth } = options;
    const parent = _hasParentNode() ? _getParentNode() : null;

    // Walk ancestors to check for composite-mark
    let insideCompositeMark = false;
    let ancestor = parent;
    while (ancestor) {
      if (ancestor.kind === 'composite-mark') {
        insideCompositeMark = true;
        break;
      }
      ancestor = ancestor.parent;
    }

    const node: ComponentNode = {
      id: Symbol(name),
      kind,
      name,
      parent,
      children: [],
      canvasRender: canvasRender as ComponentRender | undefined,
      insideCompositeMark,
      paintByDepth,
    };

    if (parent) parent.children.push(node);
    _setParentNode(node);

    const canvasCtx = canvasRender ? getCanvasContext() : null;

    if (parent) {
      // For a canvas to paint them in the order declared, as the DOM would
      const siblings = siblingOrders.get(parent) ?? new SiblingOrder();
      siblingOrders.set(parent, siblings);
      $effect.pre(() => {
        // eslint-disable-next-line @typescript-eslint/no-unused-expressions
        siblings.version;
        node.order = untrack(() => siblings.position());
      });
      if (siblings.settled) {
        // Mounted after its siblings: paint it where it's declared, not on top
        const canvas = canvasCtx ?? getCanvasContext();
        siblings.request(() => {
          parent.reordered = true;
          canvas.invalidate();
        });
      }
    }

    if (canvasRender) {
      if (canvasRender.deps) {
        $effect.pre(() => {
          canvasRender.deps?.();
          canvasCtx?.invalidate();
        });
      }

      canvasCtx!.invalidate();
    }

    $effect.pre(() => {
      return () => {
        this._removeComponentNode(node);
        canvasCtx?.invalidate();
      };
    });

    // Every panel of a faceted chart renders the same marks with the same accessors, so only the
    // first registers.  Registering per panel bumped `_markInfosVersion` once each, and every bump
    // invalidates `flatData` → `extents` → domains → scales → every mark's positions.
    const facetPanel = getFacetPanel();
    const isRepeatedPanel = facetPanel != null && !isFirstPanel(facetPanel());

    if (markInfo && !insideCompositeMark && !isRepeatedPanel) {
      // Probe once at construction: if mark info is initially empty
      // (pixel-mode primitives where cx/cy/r are numbers), skip the
      // tracking $effect entirely. This is the common case for
      // mark-heavy scenes (force simulations, scatter plots with
      // pixel coordinates) and avoids one effect frame per primitive.
      //
      // Trade-off: a primitive that starts in pixel mode and later
      // flips to data mode (e.g. cx changes from number to string at
      // runtime) won't register a mark. This is uncommon — modes are
      // typically static — but if needed, use explicit `series` on the
      // chart instead of relying on implicit mark-derived series.
      const initial = untrack(markInfo);
      if (!isEmptyMarkInfo(initial)) {
        $effect(() => {
          const info = markInfo();
          if (isEmptyMarkInfo(info)) return;
          return untrack(() => this._addMark(info, () => this._markInfosPending++));
        });
      }
    }

    return node;
  }

  private _removeComponentNode(node: ComponentNode): void {
    if (node.parent) {
      const idx = node.parent.children.indexOf(node);
      if (idx >= 0) node.parent.children.splice(idx, 1);
    }
  }

  // Container ref (set from Chart.svelte)
  containerRef = $state<HTMLElement | undefined>();

  // Domain motion (animates base domain changes for smooth scale transitions)
  private _xDomainMotion: ReturnType<typeof createControlledMotion<number[]>> | null = null;
  private _yDomainMotion: ReturnType<typeof createControlledMotion<number[]>> | null = null;
  private _xDomainIsDate = false;
  private _yDomainIsDate = false;

  // Meta data - reactive to props.meta changes
  meta = $derived(this.props.meta ?? {});

  constructor(props: ChartPropsWithoutHTML<TData, XScale, YScale>, settings?: Settings) {
    this.props = props;
    if (settings) this.#settings = settings;
    // Read once — identity must stay stable for the life of the chart
    this.id = props.id ?? Symbol('Chart');

    // Bump `_markInfosVersion` once for all the marks that mount or unmount in the same flush.
    //
    // Every bump marks `flatData` → `extents` → domains → scales dirty, and with them every effect
    // of every mark already mounted that reads a scale.  Bumping once per mark made mounting N marks
    // walk that graph N times, O(N²) — a few hundred `Area`s took seconds.  Marks bump
    // `_markInfosPending` instead, which only this effect reads, and it runs after them in the same
    // flush — so the chart has every mark by the time `mount()`/`flushSync()` returns, and domain
    // motion's first domain is the one the marks give.
    let seenPending = 0;
    $effect(() => {
      const pending = this._markInfosPending;
      if (pending === seenPending) return;
      seenPending = pending;
      untrack(() => this._markInfosVersion++);
    });

    let shown = false;
    $effect.pre(() => {
      const options = this.#viewOptions;
      const angles = this.#propAngles;
      untrack(() => {
        // A view that appears starts at its own angles, having none to ease from, and a drag owns
        // the view while it lasts (ex. its rotation handed back from `onTransform`)
        const instant = !shown || !!this.transformState?.dragging;
        // Without a view the angles hold, for one that comes back
        shown = !!options;
        if (!options) return;
        if (!this.#angles && options.motion) {
          this.#angles = createControlledMotion(angles, options.motion);
        }
        const motion = this.#angles;
        if (!motion) return;
        motion.set(
          angles,
          instant ? (motion.type === 'tween' ? { duration: 0 } : { instant: true }) : undefined
        );
      });
    });

    // Create GeoState instance — pass a dimensions getter so projection
    // is available during SSR (where $effect doesn't run)
    this.geoState = new GeoState(
      () => this.props.geo ?? {},
      () => ({ width: this.width, height: this.height })
    );

    this.facetState = new FacetState(() => this);

    // Create SeriesState internally from series/seriesLayout props.
    // When no explicit series are provided, derive implicit series from mark registrations.
    this.seriesState = new SeriesState(
      () => {
        const explicit = this.props.series;
        // An explicitly-provided array is authoritative even when empty. Falling through to the
        // implicit path on `[]` deadlocks: implicit series are derived from registered marks, but
        // charts render their marks from the series, so the two oscillate and never settle.
        if (explicit) return explicit;

        // Generate implicit series from registered marks.
        // Use the value axis accessor (y for horizontal charts, x for vertical).
        const valueAxis = this.valueAxis;
        const chartValueProp = this.#valueProp;
        const chartValueKeys = Array.isArray(chartValueProp)
          ? chartValueProp.filter((k): k is string => typeof k === 'string')
          : typeof chartValueProp === 'string'
            ? [chartValueProp]
            : [];
        const chartHasOwnData =
          this.props.data != null &&
          (!Array.isArray(this.props.data) || this.props.data.length > 0);
        const implicitSeries: SeriesData<TData, any>[] = [];
        for (const { info } of this._markInfos) {
          const valueAccessor =
            valueAxis === 'y' ? info.y : valueAxis === 'z' ? (info as any).z : info.x;
          const key =
            info.seriesKey ??
            (typeof valueAccessor === 'string' ? (valueAccessor as string) : undefined);
          if (!key) continue;
          // Skip if the mark's key matches one of the chart's axis accessors.
          // When the chart has its own data, any mark using that accessor is just
          // decorating (e.g. a filtered label subset), not defining a new series.
          // Without explicit chart data, still skip unless the mark has its own
          // dataset (multi-dataset scenario).
          if (chartValueKeys.includes(key) && (chartHasOwnData || !info.data)) continue;
          if (implicitSeries.some((s) => s.key === key)) continue;
          implicitSeries.push({
            key,
            color: info.color,
            label: info.label,
            value: valueAccessor as Accessor<TData>,
            data: info.data,
          });
        }
        return implicitSeries.length > 0 ? implicitSeries : EMPTY_SERIES;
      },
      () => {
        const layout = this.seriesLayout;
        if (!layout || !layout.startsWith('stack')) return null;

        const series = this.props.series ?? [];
        // Stacked along `z`, a stack stands on an `x` category — and a `y` row, see `#stackGroupBy`
        const keyBy = this.valueAxis === 'x' ? this.props.y : this.props.x;
        const hasSeparateData = series.some((s) => s.data != null);

        return {
          layout: layout as StackLayout,
          // The raw prop rather than `this.data`: reading the filtered data here would make the
          // stack config depend on the mark registry (through `cGroups`), and a mark
          // registering mid-render then mutates state this derived is reading.  A hidden
          // category drops out via `#categoryKeys` instead — `stack()` ignores columns whose
          // key it wasn't given.
          data: hasSeparateData ? undefined : chartDataArray(this.props.data),
          keyBy: keyBy!,
          valueAccessor: this.#valueProp,
          // Anything that subdivides the plot also subdivides the stack — see `StackConfig.groupBy`
          groupBy: this.#stackGroupBy,
          // Long data stacks by the category its rows carry, since no series names the layers
          ...(this.cGroups
            ? {
                seriesBy: this.cKey,
                seriesKeys: this.cGroups ?? [],
              }
            : null),
        };
      }
    );

    // Set mounted state once component initializes
    $effect(() => {
      this.isMounted = true;
    });

    // Sync chart dimensions to geo state
    $effect(() => {
      this.geoState.chartWidth = this.width;
      this.geoState.chartHeight = this.height;
    });

    // Sync transform state to geo state
    $effect(() => {
      if (this.transformState) {
        this.geoState.transformState = this.transformState;
      }
    });

    // Call onResize callback when dimensions change
    $effect(() => {
      if (!this.isMounted) return;
      this.props.onResize?.({
        width: this.width,
        height: this.height,
        containerWidth: this.containerWidth,
        containerHeight: this.containerHeight,
      });
    });

    // Debug logging when mounted, debounced by cancelling the pending log on each re-run
    $effect(() => {
      if (
        !this.isMounted ||
        !this.props.debug ||
        (!this.props.ssr && typeof window === 'undefined')
      ) {
        return;
      }

      if (this.box) {
        const debugInfo = {
          data: this.data,
          flatData: this.flatData,
          boundingBox: this.box,
          activeGetters: this.activeGetters,
          x: this.props.x,
          y: this.props.y,
          z: this.props.z,
          r: this.props.r,
          xScale: this.xScale,
          yScale: this.yScale,
          zScale: this.zScale,
          rScale: this.rScale,
        };
        const timeout = setTimeout(() => printDebug(debugInfo), 200);
        return () => clearTimeout(timeout);
      }
    });

    // Set up domain motion if motion prop is configured
    const motionProp = props.motion;
    if (motionProp) {
      const resolved = parseMotionProp(motionProp);
      this._xDomainMotion = createControlledMotion<number[]>([], resolved);
      this._yDomainMotion = createControlledMotion<number[]>([], resolved);

      let xInit = false;
      let yInit = false;

      $effect(() => {
        const domain = this._targetXDomain;
        if (!domain || domain.length < 2) return;
        const isDate = (domain[0] as unknown) instanceof Date;
        this._xDomainIsDate = isDate;
        const numeric = isDate ? domain.map((d) => (d as unknown as Date).getTime()) : [...domain];
        // Skip animation on first value to avoid mount transition
        if (!xInit) {
          xInit = true;
          const instant =
            this._xDomainMotion!.type === 'spring'
              ? { instant: true }
              : this._xDomainMotion!.type === 'tween'
                ? { duration: 0 }
                : undefined;
          this._xDomainMotion!.set(numeric, instant);
        } else {
          this._xDomainMotion!.set(numeric);
        }
      });

      $effect(() => {
        const domain = this._targetYDomain;
        if (!domain || domain.length < 2) return;
        const isDate = (domain[0] as unknown) instanceof Date;
        this._yDomainIsDate = isDate;
        const numeric = isDate ? domain.map((d) => (d as unknown as Date).getTime()) : [...domain];
        if (!yInit) {
          yInit = true;
          const instant =
            this._yDomainMotion!.type === 'spring'
              ? { instant: true }
              : this._yDomainMotion!.type === 'tween'
                ? { duration: 0 }
                : undefined;
          this._yDomainMotion!.set(numeric, instant);
        } else {
          this._yDomainMotion!.set(numeric);
        }
      });
    }
  }

  // Use $derived fields instead of getters for caching
  containerWidth = $derived(this.props.width ?? this._containerWidth);
  containerHeight = $derived(this.props.height ?? this._containerHeight);

  // The chart's rows before a legend hides any of them — which is what `cDomain` is read from.
  //
  // When `<Chart data>` is passed with a non-empty dataset, it's canonical —
  // marks with their own `data` (e.g. filtered label subsets) still contribute
  // to `flatData` for domain calculation but don't replace iteration data.
  // Otherwise fall back to `visibleSeriesData` so simplified charts that pass
  // data via series definitions still work, with reactive recomputation when
  // series are shown/hidden via legend.
  #sourceData = $derived.by(() => {
    const propsData = this.props.data;
    if (propsData != null && (!Array.isArray(propsData) || propsData.length > 0)) {
      return propsData;
    }
    if (this.seriesState?.visibleSeriesData?.length) {
      return this.seriesState.visibleSeriesData;
    }
    return [];
  });

  /**
   * The colour column a mark named in its own `fill` / `stroke` — `<Circle fill="island">` — for a
   * chart that declared no `c` of its own.
   *
   * Only the domain and per-row lookups follow from this.  `cGroups` deliberately does not, so an
   * implied channel can't start naming a legend, filtering rows, or splitting a stack: those are
   * what `ChartState.data` is built from, and `data` is read while marks are still registering.
   * A colour never decides *which* marks render, so deriving one from the registry can't change
   * the set being registered — the same reason `flatData` can read it.
   */
  #impliedC = $derived.by<string | undefined>(() => {
    if (this.props.c != null) return undefined;

    const first = chartDataArray(this.#sourceData)[0];
    if (first == null) return undefined;

    let key: string | undefined;
    for (const { info } of this._markInfos) {
      const named = colorPropDataKey(info.color, first);
      if (named == null) continue;
      // Marks naming different columns leave the chart with no one colour channel, and picking
      // either would be a guess — so it keeps what it declared, which is nothing
      if (key != null && key !== named) return undefined;
      key = named;
    }
    return key;
  });

  /**
   * The colour channel: `c` where the chart declared one, else the column a mark implied.
   *
   * What to read to ask *whether the chart has colours at all* — `config.c` answers the narrower
   * question of whether `c` was passed.
   */
  cChannel = $derived(this.props.c ?? this.#impliedC);

  /**
   * The groups `c` names, or `null` when the chart's `series` name them instead.
   *
   * An ordinal `c` scale with no configured series is a chart whose groups live in the data —
   * `x1="fruit"` with `c="fruit"`, say — and the lone implicit series names none of them.  A
   * continuous `c` is a ramp instead, which the legend draws with nothing to click.
   *
   * What a legend lists, what stacks, and what `cKey` reads a row's group from.
   */
  cGroups = $derived.by<any[] | null>(() => {
    // The declared prop, never `cChannel` — an implied channel must not reach here.  `data` is
    // built from this and is upstream of every scale, so a dependency on the mark registry closes
    // a loop: a scale change re-runs each mark's registration effect, which re-registers, which
    // invalidates `data`, which changes the scales.  Measured on `Waffle/stacked`: 13s and drawn
    // with the prop, 254s and blank with `cChannel`.  See `Waffle.svelte.test.ts`.
    if (this.props.c == null) return null;

    // Read from the `series` prop rather than `SeriesState.isDefaultSeries`, which also counts
    // the series inferred from registered marks — the same hazard by a different route.  Series
    // inferred from marks name nothing a legend could select anyway.
    const configured = this.props.series ?? [];
    const seriesNameThem =
      configured.length > 1 || (configured.length === 1 && configured[0].key !== 'default');
    if (seriesNameThem) return null;

    // Naming a column (`c="fruit"`) says that column holds the category.  A computed accessor
    // (`c={(d) => (d.value < 0 ? 'under' : 'over')}`) is a colour per row instead — grouping on it
    // would cut one series into a path per colour, joining points that aren't adjacent.
    if (typeof this.props.c !== 'string') return null;

    // Categories are labels rather than measurements.  A numeric domain is a ramp, and an array
    // or object is the chart reading `c` off another channel — `BarChart` passes its value
    // accessor, so a `y={['start', 'end']}` interval arrives here as a pair per row.
    const domain = Array.isArray(this.cDomain) ? this.cDomain : null;
    const first = domain?.[0];
    return typeof first === 'string' || typeof first === 'boolean' ? domain : null;
  });

  /**
   * `seriesLayout` with `auto` resolved to what it means for this chart.
   *
   * A value given as an explicit interval is a pair of positions rather than a magnitude, so
   * there is nothing to accumulate — a duration bar or a waterfall stays as drawn.
   *
   * Something also has to name the layers — two or more configured `series`, or an ordinal `c` —
   * or there is one thing per band and stacking it would change nothing.
   *
   * Stacking about zero (`stackDiverging`) rather than end to end (`stack`) is what lets a
   * population pyramid keep its two sides, and costs nothing when every value has the same sign.
   *
   * `group` is deliberately not inferred: an `x1` sub-band has to be asked for.
   */
  seriesLayout = $derived.by<Exclude<SeriesLayout, 'auto'>>(() => {
    const layout = this.props.seriesLayout ?? 'auto';
    if (layout !== 'auto') return layout;

    // Either axis: a mark can draw along the one the chart doesn't call its value axis — a
    // horizontal `Waffle` reads an interval from `x` while `valueAxis` is still `y`.
    //
    // The interval can also be in the data rather than the accessor — `groupStackData` puts a
    // `[y0, y1]` pair on each row, which the chart then reads with a single `y="values"`.
    const first = chartDataArray(this.#sourceData)[0];
    for (const value of [this.props.y, this.props.x]) {
      if (Array.isArray(value)) return 'overlap';
      if (value != null && first != null && Array.isArray(accessor(value)(first))) return 'overlap';
    }

    // There has to be a magnitude to accumulate.  A chart that positions its marks itself — a
    // beeswarm placing points along one axis with no accessor on the other — has nothing to
    // stack, and inferring one would give that axis a domain, and so ticks and gridlines.
    const configured = this.props.series ?? [];
    const valueOf = this.#valueProp;
    if (valueOf == null && configured.length === 0) return 'overlap';

    // Only layers the chart was *configured* with count.  `SeriesState.series` also holds the
    // series inferred from registered marks, and two marks drawn for comparison name nothing to
    // stack — they'd just be scaled to a total neither of them draws.
    const namesLayers = configured.length > 1 || this.cGroups != null;
    return namesLayers ? 'stackDiverging' : 'overlap';
  });

  /**
   * Whether the chart is stacked — the layout resolved to a stack *and* some mark draws it.
   *
   * An inferred layout leaves lines, points and hand-grouped marks reading raw values, so a
   * chart can resolve to a stack that nothing on it draws.  Ask this when positioning against
   * the stack — the value domain, a `Highlight`, an annotation.  `series.stackLayout` is the
   * narrower question of how the stack accumulates, which a mark asks about itself.
   */
  isStacked = $derived.by(() => {
    if (this.seriesState.stackLayout == null) return false;
    const marks = this._markInfos;
    // A stack that was asked for stands before its marks mount.  An inferred one has to be earned
    // by a mark that draws it — otherwise a chart of lines, which registers nothing that stacks,
    // is scaled to a total nothing on it shows.
    if (marks.length === 0) return !this.seriesLayoutAuto;
    return marks.some(({ info }) => this.#drawsStack(info));
  });

  /**
   * The rest of a mark's own stacking guard, from what it registered: it draws the stack only if
   * it also names a layer — a series key, or the row itself when the categories live in the data
   * — and isn't a mark that brought its own rows to an inferred stack.
   */
  #drawsStack(info: MarkInfo) {
    return (
      !!info.stacks &&
      (info.seriesKey != null || this.seriesState.stacksByCategory) &&
      !(this.seriesLayoutAuto && info.data != null)
    );
  }

  /** Whether the resolved `seriesLayout` was inferred rather than asked for */
  seriesLayoutAuto = $derived((this.props.seriesLayout ?? 'auto') === 'auto');

  /**
   * The stacked accessors a mark should draw with, or `null` to draw its raw values.
   *
   * `stacksImplicitly` is the mark opting in: bars, areas and waffles are layers by nature, while
   * lines and points are read against a shared baseline and only stack when a chart asks for it.
   * So an inferred layout recruits the first group and leaves the second alone.
   *
   * `ownData` is a mark handed its own rows, already grouped by whoever handed them over — an
   * inferred layout leaves those alone too.
   *
   * A `seriesKey` isn't required when the layers are named by the rows: long data says which
   * layer it is, so the key has nothing to add.
   */
  stackAccessorsFor(options: {
    seriesKey?: string;
    ownData?: boolean;
    stacksImplicitly?: boolean;
  }) {
    const { seriesKey, ownData = false, stacksImplicitly = false } = options;

    if (this.series.stackLayout == null) return null;
    if (this.seriesLayoutAuto && (!stacksImplicitly || ownData)) return null;
    if (!seriesKey && !this.series.stacksByCategory) return null;

    return this.series.getStackAccessors(seriesKey);
  }

  /**
   * An area's bottom (`y0`) and top (`y1`), from the first of:
   * - the stack it's in (areas stack by nature, see `stackAccessorsFor()`)
   * - its series' value: a `[y0, y1]` pair, or its top over the baseline
   * - the chart's `y={[0, 1]}` pair (ex. rows from d3's `stack()`)
   * - the chart's `y` over the baseline (`yBaseline`, or the bottom of the y domain)
   *
   * So everything measuring an area (ex. `Labels`' `layout="shape"`) measures the one `Area` draws.
   */
  areaAccessorsFor(options: { seriesKey?: string; ownData?: boolean }): {
    y0: (d: any) => any;
    y1: (d: any) => any;
  } {
    const { seriesKey, ownData } = options;
    const stack = this.stackAccessorsFor({ seriesKey, ownData, stacksImplicitly: true });
    if (stack) return { y0: stack.y0, y1: stack.y1 };

    const value = this.series.valueAccessor(seriesKey);
    if (Array.isArray(value)) return { y0: accessor(value[0]), y1: accessor(value[1]) };

    // `y={[0, 1]}`: each row's bottom and top by index
    const [bottom, top] = Array.isArray(this.config.y) ? this.config.y : [];
    return {
      y0:
        bottom === 0
          ? (d: any) => this.y(d)[0]
          : () => this.props.yBaseline ?? min(this.yScale.domain() as number[]),
      y1: value ? accessor(value) : top === 1 ? (d: any) => this.y(d)[1] : this.y,
    };
  }

  /**
   * A value re-read against the stack — the top of `seriesKey`'s segment at `keyValue`.
   *
   * An annotation naming a series carries that series' own value, which is only where it's drawn
   * when nothing stacks.  Returns the value unchanged when no series is named, when the chart
   * isn't stacked, or when the stack holds nothing at that category — a facet panel or sub-band,
   * where the category alone can't say which stack is meant.
   */
  stackedValue(seriesKey: string | undefined, keyValue: any, value: any) {
    if (seriesKey == null || !this.isStacked) return value;
    return this.series.getStackValueAt(seriesKey, keyValue)?.[1] ?? value;
  }

  /**
   * The row's key on the `c` channel — its legend swatch — or `null` when the chart's `series`
   * name the legend's items instead.  The category beside `cGet`'s color.
   *
   * `c` doubles as the series channel when nothing else divides the data — what colors the marks
   * groups them.  Marks fade and the legend hides against this the way they do against a series
   * key, so a legend backed by an ordinal `c` scale acts on what it names — as `PieChart` already
   * does with its slices.
   *
   * Distinct from `g`, which groups the *paths* a `Spline` / `Area` draws: a chart can set both
   * (`g="id"` with `c="group"`), and it's `c` the legend names.
   */
  cKey = $derived.by<(d: any) => any>(() => (this.cGroups ? (d: any) => this.c(d) : () => null));

  data = $derived.by(() => {
    const data = this.#sourceData;
    // Rows of a `c` category the legend has hidden.  Dropped here rather than at the marks so the
    // scales follow too — the sub-band the category held is released, and the bars left widen
    // into it, the way hiding a series does.
    const selected = this.seriesState?.selectedKeys;
    if (!this.cGroups || !selected || selected.isEmpty() || !Array.isArray(data)) {
      return data;
    }
    return data.filter((d: any) => selected.isSelected(this.c(d)));
  });

  flatData = $derived.by(() => {
    const base = (this.props.flatData ?? this.data) as TData[];

    // Include data from marks that have their own data but aren't already in a series
    const extra: TData[] = [];
    // Appending the same array twice can't widen a domain, and a mark repeated across facet
    // panels registers its data once per panel — which grew `flatData` (and every domain
    // recalculation over it) by a factor of the panel count.
    const seen = new Set<unknown>();
    for (const { info } of this._markInfos) {
      if (!info.data || seen.has(info.data)) continue;
      seen.add(info.data);
      // If this mark's exact data array is already included via a series, skip it.
      // Use reference equality (===) so marks sharing the same accessor key but
      // different data arrays (e.g. two Circle marks with separate datasets) are
      // both included in domain calculation.
      const key = info.seriesKey ?? (typeof info.y === 'string' ? (info.y as string) : undefined);
      if (key && this.seriesState?.series.some((s) => s.key === key && s.data === info.data))
        continue;
      extra.push(...info.data);
    }

    if (extra.length === 0) return base;
    return [...base, ...extra] as TData[];
  });

  // Cached scale props - use this.flatData which derives from seriesState.visibleSeriesData when available
  _xScaleProp = $derived.by(() => {
    if (this.props.xScale) return this.props.xScale;
    // When xInterval is set, use scaleTime (takes precedence over bandPadding)
    if (this.props.xInterval) return scaleTime();
    // When bandPadding is set and x is the category axis, use scaleBand with padding
    if (this.props.bandPadding != null && this.valueAxis === 'y') {
      return scaleBand().padding(this.props.bandPadding);
    }
    return autoScale(
      this.brushXDomain ?? this.props.xDomain ?? this.groupXDomain,
      this.flatData,
      this.x
    );
  });

  _yScaleProp = $derived.by(() => {
    if (this.props.yScale) return this.props.yScale;
    // When yInterval is set, use scaleTime (takes precedence over bandPadding)
    if (this.props.yInterval) return scaleTime();
    // When bandPadding is set and y is the category axis, use scaleBand with padding
    if (this.props.bandPadding != null && this.valueAxis === 'x') {
      return scaleBand().padding(this.props.bandPadding);
    }
    return autoScale(
      this.brushYDomain ?? this.props.yDomain ?? this.groupYDomain,
      this.flatData,
      this.y
    );
  });

  _zScaleProp = $derived.by(() => {
    return this.props.zScale ?? autoScale(this.props.zDomain, this.flatData, this.props.z);
  });

  _rScaleProp = $derived(this.props.rScale ?? scaleSqrt());

  xRangeProp = $derived(
    this.props.xRange ? this.props.xRange : this.props.radial ? [0, 2 * Math.PI] : undefined
  );

  yRangeProp = $derived(
    this.props.yRange ??
      (this.props.radial ? ({ height }: { height: number }) => [0, height / 2] : undefined)
  );

  /** Transform-aware range for band scales in domain mode (D3 range-rescaling pattern) */
  private _xScaleRange = $derived.by(() => {
    if (
      this.#transform?.mode === 'domain' &&
      (this.#transform.axis === 'x' || this.#transform.axis === 'both') &&
      isScaleBand(this._xScaleProp) &&
      this.width > 0
    ) {
      const { scale, translate } = this.#transform;
      return [translate.x, translate.x + this.width * scale];
    }
    return this.xRangeProp;
  });

  private _yScaleRange = $derived.by(() => {
    if (
      this.#transform?.mode === 'domain' &&
      (this.#transform.axis === 'y' || this.#transform.axis === 'both') &&
      isScaleBand(this._yScaleProp) &&
      this.height > 0
    ) {
      const { scale, translate } = this.#transform;
      return [translate.y, translate.y + this.height * scale];
    }
    return this.yRangeProp;
  });

  yReverse = $derived(!isScaleBand(this._yScaleProp) && !isScaleTime(this._yScaleProp));

  private resolveAccessor(axis: 'x' | 'y') {
    const axisAccessor = axis === 'x' ? this.props.x : this.props.y;
    if (axisAccessor) {
      return makeAccessor(axisAccessor);
    } else if (this.valueAxis === axis && this.seriesState && !this.seriesState.isDefaultSeries) {
      // Derive accessor from series (explicit or mark-implied) values/keys
      return accessor(this.seriesState.series.map((s) => s.value ?? s.key));
    }

    // Derive position axis accessor from registered marks when not set on the Chart.
    // This allows marks like <Circle cx="date" cy="value" /> to define the axes
    // without requiring x/y on the Chart itself.
    const markAxisKeys: string[] = [];
    for (const { info } of this._markInfos) {
      const markKey = axis === 'x' ? info.x : info.y;
      if (typeof markKey === 'string' && !markAxisKeys.includes(markKey)) {
        markAxisKeys.push(markKey);
      }
    }
    if (markAxisKeys.length > 0) {
      return accessor(markAxisKeys.length === 1 ? markAxisKeys[0] : markAxisKeys);
    }

    // No accessor available — identity function
    return makeAccessor(axisAccessor);
  }

  x = $derived(this.resolveAccessor('x'));
  y = $derived(this.resolveAccessor('y'));
  z = $derived(makeAccessor(this.props.z));
  r = $derived(makeAccessor(this.props.r));
  c = $derived(accessor(this.cChannel));
  x1 = $derived(makeAccessor(this.props.x1));
  y1 = $derived(makeAccessor(this.props.y1));

  /**
   * Partitions rows into separate stacks, or `undefined` when there's a single stack per category.
   *
   * A stack belongs to whatever subdivides the plot around it: the facet panel it's drawn in, and
   * the `x1` / `y1` sub-band it's positioned within (grouped *and* stacked bars).  Without this
   * the stacks of every panel and group collide, since they share a `keyBy` value.
   */
  #stackGroupBy = $derived.by<((d: any) => string) | undefined>(() => {
    const facet = this.facetState.enabled ? this.facetState : null;
    const subBand = this.props.x1 != null ? this.x1 : this.props.y1 != null ? this.y1 : null;
    // Stacked along `z`, each `y` row holds stacks of its own
    const row = this.valueAxis === 'z' ? this.y : null;
    if (!facet && !subBand && !row) return undefined;

    return (d: any) =>
      JSON.stringify([
        facet ? facetKey(facet.x?.(d), facet.y?.(d)) : null,
        subBand ? (subBand(d) ?? null) : null,
        row ? (row(d) ?? null) : null,
      ]);
  });

  filteredExtents = $derived(filterObject($state.snapshot(this.props.extents ?? {})));

  activeGetters = $derived({
    x: this.x,
    y: this.y,
    z: this.z,
    r: this.r,
  });

  /** The chart's padding, with the room its axes reserve for the `'auto'` sides */
  paddingState = new PaddingState(() => this.props);

  /** The padding, in pixels per side (`paddingState.current`) */
  get padding() {
    return this.paddingState.current;
  }

  /** @deprecated Use `paddingState.autoSides` */
  get autoPaddingSides() {
    return this.paddingState.autoSides;
  }

  box = $derived.by(() => {
    const top = this.padding.top;
    const right = this.containerWidth - this.padding.right;
    const bottom = this.containerHeight - this.padding.bottom;
    const left = this.padding.left;
    // Never negative, as when the container is hidden (0 wide) or the padding outgrows it: a
    // negative plot would draw mirrored, and an `'auto'` side fitting the labels that pushes out
    // would push them further, without end
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);

    if (this.props.verbose === true) {
      if (width <= 0 && this.isMounted === true) {
        console.warn(
          `[LayerChart] Target div has zero or negative width (${width}). Did you forget to set an explicit width in CSS on the container?`
        );
      }
      if (height <= 0 && this.isMounted === true) {
        console.warn(
          `[LayerChart] Target div has zero or negative height (${height}). Did you forget to set an explicit width in CSS on the container?`
        );
      }
    }

    return {
      top,
      left,
      bottom,
      right,
      width,
      height,
    };
  });

  /**
   * Panel layout when `fx` / `fy` partition the chart.  `width` / `height` below are one panel's
   * box rather than the whole plot area, so every scale, mark, and axis computes against a single
   * panel and the enclosing `<Facet>` translate places it.
   */
  facetState!: FacetState;

  get facet() {
    return this.facetState;
  }

  /**
   * Whether the facet panel is the band the tooltip resolves to — `facet` mode, asked for.
   *
   * A band scale inside a panel groups the same way `x1` / `y1` do inside a band, so it can be
   * read either way: `band` resolves to a bar, and `facet` to the panel around it — the highlight
   * marking the whole panel and the tooltip listing its rows, which is what a group of a few bars
   * wants.  Asked for rather than inferred from the presence of `fx`, so that faceting a chart
   * doesn't quietly change what its tooltip points at.
   *
   * Configured series rule it back out: each row then carries the whole set rather than one
   * sub-band's share of it, so a band already *is* a row, and one rect over the panel would
   * resolve every hover in it to the panel's first row.
   */
  facetBand = $derived.by(
    () =>
      this.facetState.enabled && this.tooltip.mode === 'facet' && this.seriesState.isDefaultSeries
  );

  width = $derived(this.facetState.width);
  height = $derived(this.facetState.height);

  #settings: Settings = defaultSettings;

  /** How the plot is seen: the `view` prop, else the chart's settings; `null` when flat */
  view = $derived(
    resolveView(this.props.view !== undefined ? this.props.view : this.#settings.view)
  );

  /**
   * What an `isometric` view draws with (see `isometric`), or `null`.  Marks reach the geometry and
   * components of height through this, so a chart that never uses `isometric` doesn't bundle them.
   */
  isometric = $derived(this.view?.type === 'isometric' ? this.view.isometric : null);

  /** The view's options as given (its angles and `motion` among them), or `null` */
  #viewOptions = $derived(this.view?.options ?? null);

  /**
   * Whether the transform can rotate the view as well as pan and zoom it.  With a geo projection,
   * only in `'canvas'` mode, as the others drive the projection.
   */
  viewTransform = $derived(
    !!this.view &&
      !!this.props.transform?.mode &&
      this.props.transform.mode !== 'none' &&
      (!this.props.geo?.projection || this.props.transform.mode === 'canvas')
  );

  /** Whether the transform can rotate the `isometric` view (see `viewTransform`) */
  get isometricTransform() {
    return this.viewTransform && !!this.isometric;
  }

  /** The view's `rotate` / `tilt`, with its defaults */
  #propAngles = $derived.by((): ViewAngles => {
    const options = this.#viewOptions ?? {};
    const defaults =
      this.view?.type === 'isometric' ? { rotate: -45, tilt: ISOMETRIC_TILT } : CAMERA_ANGLES;
    return { rotate: options.rotate ?? defaults.rotate, tilt: options.tilt ?? defaults.tilt };
  });

  /**
   * The angles eased by the view's `motion`, read once from the first view that has one (a chart
   * may start without a view).  `null` until then, following the angles as given.
   */
  #angles = $state.raw<ReturnType<typeof createControlledMotion<ViewAngles>> | null>(null);

  /** The view's angles, eased by their `motion`; a transform rotates the view from these */
  get viewAngles(): ViewAngles {
    return this.#angles?.current ?? this.#propAngles;
  }

  /** The `isometric` angles (see `viewAngles`) */
  get isometricAngles(): ViewAngles {
    return this.viewAngles;
  }

  /**
   * Where the view is turned to: the transform's rotation while it drives the view, else the
   * view's angles.  What a 3D layer points its camera along.
   */
  get viewRotation(): ViewAngles {
    const rotation = this.viewTransform ? this.transformState?.rotation : null;
    return rotation ? { rotate: rotation.x, tilt: rotation.y } : this.viewAngles;
  }

  /**
   * The resolved `isometric` options, with the transform's rotation when it drives the view.
   * `null` when the chart is flat.
   */
  #isometricOptions = $derived.by((): IsometricOptions | null => {
    const isometric = this.isometric;
    let options = this.view?.type === 'isometric' ? this.view.options : null;
    if (!isometric || !options) return null;

    // `TransformContext` loads lazily; until then the props stand
    options = { ...options, ...this.viewRotation };

    if (typeof options.aspect === 'number') return options;
    // From the scale types and domains, not the scales, whose ranges depend on the floor
    return {
      ...options,
      aspect: isometric.autoIsometricAspect(
        { scale: this._xScaleProp, domain: this._baseXDomain },
        { scale: this._yScaleProp, domain: this._baseYDomain }
      ),
    };
  });

  /**
   * The translate keeping what's at the middle of the plot there as the `isometric` view turns
   * `from` one rotation `to` another (`x` the turn, `y` the tilt) under a pan and zoom, so a drag
   * turns the view about what's been panned to rather than the floor's centre.  The point it turns
   * about is halfway up the box, as the view is centred on the box (the floor and what rises off
   * it): unpanned, the box's middle, so the view turns in place however tall it is.
   */
  isometricPivot(
    from: { x: number; y: number },
    to: { x: number; y: number },
    translate: { x: number; y: number },
    scale: number
  ) {
    const isometric = this.isometric;
    const options = this.#isometricOptions;
    if (!isometric || !options) return translate;
    return isometric.isometricPivot(
      {
        options,
        box: this.box,
        footprint: this.#isometricFootprint,
        depthAt: (floor) => this.#zDepthFor(floor),
      },
      from,
      to,
      translate,
      scale
    );
  }

  /** A radial chart draws a circle, which turns without growing — fit it as one */
  #isometricFootprint = $derived<'rect' | 'disc'>(this.props.radial ? 'disc' : 'rect');

  /**
   * The floor an `isometric` chart lays out on in place of the plot area, at the view's `aspect` so
   * resizing scales it rather than stretching it.  `null` when the chart is flat.
   */
  isometricFloor = $derived.by(() => {
    const options = this.#isometricOptions;
    if (!options || !this.isometric) return null;
    return this.isometric.fitIsometricFloor(options, this.box.width, this.box.height, {
      footprint: this.#isometricFootprint,
      depthAt: (floor) => this.#zDepthFor(floor),
    });
  });

  /** The area the scales lay out across: the isometric floor, or the plot area when flat */
  /**
   * The floor a 3D view (`perspective`, `orthographic`) lays out on: as large as fits the plot area
   * at the view's `aspect`, so resizing scales it rather than stretching it.  `null` otherwise.
   */
  #cameraFloor = $derived.by(() => {
    const view = this.view;
    if (!view || view.type === 'isometric') return null;
    return view.camera.floor(view.options, {
      box: this.box,
      radial: !!this.props.radial,
      projected: !!this.props.geo?.projection,
      x: () => ({ scale: this._xScaleProp, domain: this._baseXDomain }),
      y: () => ({ scale: this._yScaleProp, domain: this._baseYDomain }),
    });
  });

  plot = $derived(
    this.isometricFloor ?? this.#cameraFloor ?? { width: this.box.width, height: this.box.height }
  );

  /**
   * Internal, for `@layerchart/webgl`.  How a 3D layer lays the floor on screen about the plot's middle, from
   * plot pixels to pixels from the plot's corner as `isometricMatrix` maps them.  The layer sets it,
   * so a `domain` transform pans and zooms where the pointer is on the floor, and callouts lay out
   * for the view.  `null` without one.
   */
  _viewFloorMatrix = $state<AffineMatrix | null>(null);

  /**
   * Internal, for `@layerchart/webgl`.  The degrees a drag of one pixel turns a 3D view, set by a
   * 3D layer that knows better: ex. on a globe, so what's in the middle of it keeps pace with the pointer at any
   * zoom.  `null` turns it a full circle across the chart's height.
   */
  _viewTurnRate = $state<number | null>(null);

  /** The matrix every layer draws the floor through, or `null` when the chart is flat */
  isometricMatrix = $derived.by((): AffineMatrix | null => {
    const options = this.#isometricOptions;
    if (!options || !this.isometric) return null;
    return this.isometric.createIsometricMatrix(options, this.plot, this.box, {
      depth: this.zDepth,
      footprint: this.#isometricFootprint,
    });
  });

  /**
   * The tallest height on a floor of this size, from the `z` range props rather than `zScale`,
   * which depends on the floor this helps size.
   */
  #zDepthFor(floor: { width: number; height: number }) {
    if (!this.#hasHeight) return 0;
    const range = this.props.zRange;
    const values =
      typeof range === 'function'
        ? range(floor)
        : (range ?? [0, Math.min(floor.width, floor.height) / 2]);
    const numbers = (values as unknown[]).filter((v): v is number => typeof v === 'number');
    return numbers.length ? Math.max(0, ...numbers) : 0;
  }

  /**
   * Where raising a point by one pixel of `z` moves it on the flat plot (see `isometricLift`), or
   * `null` when the chart is flat.
   */
  isometricLift = $derived.by(() => {
    const options = this.#isometricOptions;
    return options && this.isometric ? this.isometric.isometricLift(options) : null;
  });

  /**
   * `items` in drawing order on an isometric floor: back to front by where `at` places each on the
   * plot, so nearer ones draw over farther ones.  As given when the chart is flat.
   */
  backToFront<T>(items: Iterable<T>, at: (item: T) => [number, number]): T[] {
    const list = [...items];
    const m = this.isometricMatrix;
    if (!m) return list;
    const depth = new Map(
      list.map((item) => {
        const [x, y] = at(item);
        return [item, m.b * x + m.d * y];
      })
    );
    return list.sort((a, b) => depth.get(a)! - depth.get(b)!);
  }

  /** Whether anything rises off the floor: a `z` channel, or a `zRange` for marks' own heights */
  #hasHeight = $derived(this.props.z != null || this.props.zRange != null);

  /** The tallest height in pixels anything rises off the floor: the top of the `z` range */
  zDepth = $derived.by(() => {
    if (!this.#hasHeight) return 0;
    const range = this.zScale.range().filter((v: unknown) => typeof v === 'number') as number[];
    return range.length ? Math.max(0, ...range) : 0;
  });

  /** Pan / zoom, then the isometric view; cached, as every layer and pointer lookup reads it */
  #layerMatrix = $derived.by((): AffineMatrix | null => {
    const isometric = this.isometricMatrix;
    const transform = this.transform;
    if (transform.mode !== 'canvas') return isometric;

    const { scale: k, translate } = transform;
    const zoom = { a: k, b: 0, c: 0, d: k, e: translate.x, f: translate.y };
    return isometric ? multiplyMatrix(zoom, isometric) : zoom;
  });

  /**
   * The `canvas` pan and zoom along one axis only, for a layer pinned on the other (`'x'` pins x,
   * following y), or `null` without a `canvas` transform
   */
  axisTransformMatrix(pinned: 'x' | 'y'): AffineMatrix | null {
    const transform = this.transform;
    if (transform.mode !== 'canvas') return null;
    const { scale: k, translate } = transform;
    return pinned === 'x'
      ? { a: 1, b: 0, c: 0, d: k, e: 0, f: translate.y }
      : { a: k, b: 0, c: 0, d: 1, e: translate.x, f: 0 };
  }

  /**
   * The matrix a layer draws through: the `canvas` pan and zoom, the `isometric` view, then the
   * layer's `center` translate (on the floor, so a radial chart turns with the rest).  `null` when
   * nothing applies.  Inverted, it maps a pointer back to the scales.
   *
   * `ignoreTransform` of `'x'` or `'y'` keeps the layer pinned along that axis: it follows the
   * `canvas` pan and zoom along the other only, without the `isometric` view.
   */
  layerMatrix({
    ignoreTransform = false,
    center = false,
  }: {
    ignoreTransform?: boolean | 'x' | 'y';
    center?: boolean | 'x' | 'y';
  } = {}): AffineMatrix | null {
    const base =
      ignoreTransform === true
        ? null
        : ignoreTransform
          ? this.axisTransformMatrix(ignoreTransform)
          : this.#layerMatrix;
    const x = center === true || center === 'x' ? this.width / 2 : 0;
    const y = center === true || center === 'y' ? this.height / 2 : 0;
    if (!x && !y) return base;
    const translate = { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
    return base ? multiplyMatrix(base, translate) : translate;
  }

  extents = $derived.by((): Extents => {
    const scaleLookup: Record<string, ScaleEntry> = {
      x: {
        scale: this._xScaleProp,
        sort: this.props.xDomainSort,
      },
      y: {
        scale: this._yScaleProp,
        sort: this.props.yDomainSort,
      },
      z: {
        scale: this._zScaleProp,
        sort: this.props.zDomainSort,
      },
      r: {
        scale: this._rScaleProp,
        sort: this.props.rDomainSort,
      },
    };

    const getters = filterObject(this.activeGetters, this.filteredExtents);
    const activeScales: Record<string, ScaleEntry> = Object.fromEntries(
      Object.keys(getters).map((k) => [k, scaleLookup[k]])
    );

    if (Object.keys(getters).length > 0) {
      const calculatedExtents = calcScaleExtents(this.flatData, getters, activeScales);
      return { ...calculatedExtents, ...this.filteredExtents };
    } else {
      return {};
    }
  });

  /**
   * Auto-derive baseline for an axis based on valueAxis.
   * The value axis gets baseline=0 (unless time scale), the category axis gets none.
   */
  private _autoBaseline(axis: 'x' | 'y'): number | null | undefined {
    const valueAxis = this.props.valueAxis;
    // Only auto-derive baseline for simplified charts that set bandPadding
    if (valueAxis == null || this.props.bandPadding == null) return undefined;
    if (valueAxis === axis) {
      // Value axis — baseline 0 unless time scale
      const scale = axis === 'x' ? this._xScaleProp : this._yScaleProp;
      return isScaleTime(scale) ? undefined : 0;
    }
    // Category axis — no baseline
    return undefined;
  }

  /**
   * Every non-null value the visible series contribute to `axis`'s domain.
   *
   * Inlines what `data.flatMap(acc).filter((v) => v != null)` would do —
   * an array-valued accessor returns one array per datum, hence the single
   * level of flattening — to avoid the intermediate arrays.
   */
  #getAxisSeriesValues(axis: 'x' | 'y'): any[] {
    const seriesState = this.seriesState;
    if (!seriesState || seriesState.isDefaultSeries) return [];

    const axisAccessor = axis === 'x' ? this.props.x : this.props.y;
    const values: any[] = [];

    for (const s of seriesState.visibleSeries) {
      const acc = accessor(s.value ?? axisAccessor ?? s.key);
      for (const d of s.data ?? chartDataArray(this.data)) {
        const value = acc(d);
        if (Array.isArray(value)) {
          for (const v of value) if (v != null) values.push(v);
        } else if (value != null) {
          values.push(value);
        }
      }
    }

    return values;
  }

  /**
   * Memoized per axis. `resolveDomain` re-runs whenever the registered marks
   * change — each `_markInfosVersion` bump — so recollecting these inline
   * made that cost O(series × rows) every time. Only the mark loop in
   * `resolveDomain` depends on `_markInfos`; these values don't, so the
   * repeated calls reuse them.
   */
  #xSeriesValues: any[] = $derived(this.#getAxisSeriesValues('x'));
  #ySeriesValues: any[] = $derived(this.#getAxisSeriesValues('y'));

  /**
   * Resolves the domain for a given axis based on props, series state, and data.
   * Handles explicit domains, intervals, baselines, and series-specific calculations.
   */
  private resolveDomain(axis: 'x' | 'y'): DomainType | undefined {
    // `null` is a meaningful value for these props — "take the extent from the data, without a
    // baseline" — so it has to survive the fallback to a chart group's shared domain, which `??`
    // would step over the same way it steps over `undefined`.
    const brushDomain = axis === 'x' ? this.brushXDomain : this.brushYDomain;
    const propDomain = axis === 'x' ? this.props.xDomain : this.props.yDomain;
    const groupDomain = axis === 'x' ? this.groupXDomain : this.groupYDomain;
    const domain = brushDomain ?? (propDomain !== undefined ? propDomain : groupDomain);
    const interval = axis === 'x' ? this.props.xInterval : this.props.yInterval;
    const explicitBaseline = axis === 'x' ? this.props.xBaseline : this.props.yBaseline;
    // Use explicit baseline if provided (null means "no baseline"), otherwise auto-derive
    const baseline = explicitBaseline !== undefined ? explicitBaseline : this._autoBaseline(axis);
    const axisAccessor = axis === 'x' ? this.props.x : this.props.y;

    // If explicit domain is provided, use it
    if (domain !== undefined) return domain;

    // Series-specific domain calculation (only applies if the value axis)
    if (this.valueAxis === axis && this.seriesState) {
      // For stacked series, collect all y0/y1 values for domain calculation.  Only when some
      // mark actually draws the stack — a chart of marks that read the raw accessor (two
      // `Spline`s compared against each other, say) would otherwise be scaled to totals nothing
      // on it draws.  No registered marks at all means the chart hasn't been composed by hand,
      // so the stack stands.
      if (this.isStacked) {
        // Read inside the guard.  This is the value domain — every scale hangs off it, and every
        // mark off those — so subscribing it to the mark registry meant each mark registering
        // during mount invalidated the domain, rebuilt the scales, and redrew every path from
        // them.  Measured on a 5,000-point `LineChart`: 4 path builds per mount instead of 2.
        const marks = this._markInfos;

        // Collect in a single pass — see `getStackedValues`, which hoists the
        // `keyBy` accessor and stack derived reads out of the per-row loop.
        const stacked = this.seriesState.getStackedValues(chartDataArray(this.data));

        // Marks that sit beside the stack rather than in it — a target line over stacked bars —
        // still have to fit, so their values are pooled with the stack's rather than replaced.
        const beside: any[] = [];
        for (const { info } of marks) {
          if (this.#drawsStack(info)) continue;
          const markAccessor = axis === 'y' ? info.y : info.x;
          if (!markAccessor) continue;
          const rows = info.data ?? chartDataArray(this.data);
          beside.push(...rows.flatMap(accessor(markAccessor)));
        }

        const values = beside.length ? [...stacked, ...beside].filter((v) => v != null) : stacked;
        if (values.length > 0) return extent(values);
      }

      // For non-default series, calculate domain from all visible series values
      if (!this.seriesState.isDefaultSeries) {
        const seriesValues = axis === 'x' ? this.#xSeriesValues : this.#ySeriesValues;

        // Also include data from registered marks whose data isn't the primary
        // data for any visible series. This handles marks with the same accessor
        // key but different data arrays (e.g. two Circle marks pointing at
        // separate datasets with the same field name).
        const extraMarkValues: any[] = [];
        for (const { info } of this._markInfos) {
          if (!info.data) continue;
          const infoKey =
            info.seriesKey ?? (typeof info.y === 'string' ? (info.y as string) : undefined);
          if (
            infoKey &&
            this.seriesState.visibleSeries.some((s) => s.key === infoKey && s.data === info.data)
          )
            continue;
          const markAccessor = (axis === 'y' ? info.y : info.x) ?? axisAccessor;
          if (markAccessor) {
            extraMarkValues.push(...info.data.flatMap(accessor(markAccessor)));
          }
        }

        // `seriesValues` is already null-filtered, so skip the copy entirely in
        // the common case where no mark contributes its own data.
        const allValues = extraMarkValues.length
          ? [...seriesValues, ...extraMarkValues].filter((v) => v != null)
          : seriesValues;
        if (allValues.length > 0) {
          if (baseline != null) {
            // Reduce first, then fold in the baseline — spreading every value
            // into `min`/`max` copied the whole array twice.
            return [min([baseline, min(allValues)]), max([baseline, max(allValues)])];
          }
          return extent(allValues);
        }
        // Series are metadata-only (e.g. categorical legend with no per-series
        // values on the axis) — fall through to other resolution paths.
      }
    }

    // Interval-based domain: extend to the next interval offset
    if (interval != null && Array.isArray(this.data) && this.data.length > 0) {
      const lastValue = accessor(axisAccessor)(this.data[this.data.length - 1]);
      return [null, interval.offset(lastValue)];
    }

    // Baseline-based domain: include the baseline value in the extent
    if (baseline != null && Array.isArray(this.data)) {
      const values = this.data.flatMap(accessor(axisAccessor));
      // Reduce first, then fold in the baseline — spreading every value into
      // `min`/`max` copied the whole array twice.
      return [min([baseline, min(values)]), max([baseline, max(values)])];
    }
  }

  _xDomain = $derived.by((): DomainType | undefined => this.resolveDomain('x'));
  _yDomain = $derived.by((): DomainType | undefined => this.resolveDomain('y'));

  /** Full domain from data/props before any transform override */
  _baseXDomain = $derived(calcDomain('x', this.extents, this._xDomain));
  _baseYDomain = $derived(calcDomain('y', this.extents, this._yDomain));

  /**
   * Whether the transform zooms a band scale's domain (`mode: 'domain'`), which it never zooms out
   * past its full width
   */
  _isBandDomainTransform = $derived.by(() => {
    const transform = this.props.transform;
    if (transform?.mode !== 'domain') return false;
    const axis = transform.axis ?? 'both';
    return (
      (axis !== 'y' && isScaleBand(this._xScaleProp)) ||
      (axis !== 'x' && isScaleBand(this._yScaleProp))
    );
  });

  /**
   * `transform.scaleExtent` as the transform applies it, outside `projection` mode (which scales
   * it by the projection's own scale): at least 1 zooming a band scale's domain
   */
  _transformScaleExtent = $derived.by((): [number, number] | undefined => {
    const extent = this.props.transform?.scaleExtent;
    if (!this._isBandDomainTransform) return extent;
    return [Math.max(1, extent?.[0] ?? 1), extent?.[1] ?? Infinity];
  });

  /**
   * Where the transform starts, for a chart that opens zoomed — a `zoomToBrush()` that arrived
   * before `TransformContext` had loaded, `transform.initial`, or `transform.initialDomain`.
   *
   * `TransformContext` takes this as its initial scale/translate, so the chart it mounts into is
   * already where it should be.
   */
  _initialTransform = $derived.by(() => {
    const initial = this.props.transform?.initial;
    if (initial && !this.#initialZoom) {
      return (
        resolveInitialView(
          initial,
          { width: this.width, height: this.height },
          this._transformScaleExtent,
          this.props.transform?.mode === 'domain' ? this._domainReversed : undefined
        ) ?? undefined
      );
    }

    const zoom =
      this.#initialZoom ??
      (this.props.transform?.initialDomain
        ? {
            brush: {
              x: this.props.transform.initialDomain.x ?? [null, null],
              y: this.props.transform.initialDomain.y ?? [null, null],
            },
            axis: this.props.transform.axis ?? 'x',
          }
        : undefined);
    if (!zoom) return undefined;

    const fitted = transformForBrush(zoom.brush, zoom.axis, this.#brushedAxes());
    return fitted && { scale: fitted.scale, translate: fitted.translateAt(fitted.scale) };
  });

  /**
   * The live transform, or the initial one standing in while `TransformContext` loads — that
   * import is async, so a chart opening zoomed would otherwise paint the full domain first.
   */
  #transform = $derived.by(() => {
    if (this.transformState) return this.transformState;

    const props = this.props.transform;
    if (!props) return undefined;
    const initial = this._initialTransform;
    const pending = this.#pendingTransform;
    if (!initial && !pending) return undefined;

    return {
      mode: props.mode ?? 'none',
      axis: props.axis ?? 'both',
      scale: pending?.scale ?? initial?.scale ?? 1,
      translate: pending?.translate ?? initial?.translate ?? { x: 0, y: 0 },
    };
  });

  /**
   * The domain a `mode: 'domain'` transform narrows an axis to, at one of its two positions —
   * where it sits now, and where it is heading.  Any other mode leaves the axis alone.
   *
   * The two only differ while the transform itself animates (`transform.motion`).  Drawing follows
   * `'current'`, so the chart moves with the animation; anything sharing the domain follows
   * `'target'`, or it would publish every frame the animation passes through and have whoever
   * listens re-aim at each one.
   */
  #transformDomain(axis: 'x' | 'y', at: 'current' | 'target') {
    const base = axis === 'x' ? this._baseXDomain : this._baseYDomain;
    if (!this.#zoomsDomain(axis)) return base;

    const along = axis === 'x' ? this._domainAxisX : this._domainAxisY;
    // (A band scale's range is zoomed instead)
    if (!along || base.length < 2) return base;

    // `targetScale` / `targetTranslate` live on `TransformState`; the fallback has neither, and
    // isn't animating either, so its current position is also where it is heading
    const transform = this.#transform;
    const target = at === 'target' && this.transformState ? this.transformState : null;
    const scale = (target ? target.targetScale : transform?.scale) ?? 1;
    const translate = (target ? target.targetTranslate : transform?.translate)?.[axis] ?? 0;

    // Not zoomed: exactly as given, unless `xNice` / `yNice` rounds it
    const nice = axis === 'x' ? this.xNice : this.yNice;
    if (scale === 1 && translate === 0 && !nice) return base;

    const domain = [along.start, along.end].map((at) => along.valueAt((at - translate) / scale));
    return domain.every((value) => Number.isFinite(+value)) ? domain : base;
  }

  /**
   * `xNice` / `yNice`, unless the domain is zoomed: that's rounded once, with all of it in view, or
   * it would jump from one round number to the next
   */
  #niceNow(axis: 'x' | 'y') {
    const along = axis === 'x' ? this._domainAxisX : this._domainAxisY;
    if (this.#zoomsDomain(axis) && along) return false;
    return axis === 'x' ? this.xNice : this.yNice;
  }

  /** Whether a `domain` transform pans and zooms an axis, however far it has */
  #zoomsDomain(axis: 'x' | 'y') {
    const mode = this.#transform?.mode ?? this.props.transform?.mode;
    if (mode !== 'domain') return false;
    const zoomed = this.#transform?.axis ?? this.props.transform?.axis ?? 'both';
    if (zoomed !== axis && zoomed !== 'both') return false;
    // Read the plot size only once a domain transform applies — it depends on `padding`, which may
    // itself be derived from this domain (e.g. sized to fit the axis labels)
    return (axis === 'x' ? this.width : this.height) > 0;
  }

  #brushedAxes() {
    return {
      x: { domain: this._baseXDomain, axis: this._domainAxisX, size: this.width },
      y: { domain: this._baseYDomain, axis: this._domainAxisY, size: this.height },
    };
  }

  /** What `xDomain` / `yDomain` animate toward */
  _targetXDomain = $derived(this.#transformDomain('x', 'current'));
  _targetYDomain = $derived(this.#transformDomain('y', 'current'));

  /** Where the transform is heading — what a chart shares with its group */
  _transformTargetXDomain = $derived(this.#transformDomain('x', 'target'));
  _transformTargetYDomain = $derived(this.#transformDomain('y', 'target'));

  /** Effective domain — animated via motion if configured */
  xDomain = $derived.by(() => {
    if (this._xDomainMotion) {
      const animated = this._xDomainMotion.current;
      if (this._xDomainIsDate) {
        return animated.map((v: number) => new Date(v)) as number[];
      }
      return animated;
    }
    return this._targetXDomain;
  });

  yDomain = $derived.by(() => {
    if (this._yDomainMotion) {
      const animated = this._yDomainMotion.current;
      if (this._yDomainIsDate) {
        return animated.map((v: number) => new Date(v)) as number[];
      }
      return animated;
    }
    return this._targetYDomain;
  });

  /** Heights measure up from the floor, so a `z` domain from the data includes `0` */
  zDomain = $derived.by(() => {
    // Stacked along `z`, the domain reaches the tops of the stacks
    if (this.props.zDomain === undefined && this.valueAxis === 'z' && this.isStacked) {
      const stacked = this.seriesState.getStackedValues(chartDataArray(this.data));
      if (stacked.length > 0) {
        const [min, max] = extent(stacked) as [number, number];
        return [Math.min(0, min), Math.max(0, max)];
      }
    }
    const domain = calcDomain('z', this.extents, this.props.zDomain);
    if (this.props.zDomain !== undefined) return domain;
    const marks = this.#markZExtent;
    if (!Array.isArray(domain) || domain.length !== 2) {
      return marks ? [Math.min(0, marks[0]), Math.max(0, marks[1])] : domain;
    }
    const [min, max] = domain;
    if (typeof min !== 'number' || typeof max !== 'number') return domain;
    return [Math.min(0, min, marks?.[0] ?? min), Math.max(0, max, marks?.[1] ?? max)];
  });

  /** The heights marks draw from values of their own (`MarkInfo.zExtent`), or `null` for none */
  #markZExtent = $derived.by((): [number, number] | null => {
    let result: [number, number] | null = null;
    for (const { info } of this._markInfos) {
      const range = info.zExtent;
      if (!range) continue;
      result = result
        ? [Math.min(result[0], range[0]), Math.max(result[1], range[1])]
        : [range[0], range[1]];
    }
    return result;
  });
  rDomain = $derived(calcDomain('r', this.extents, this.props.rDomain));

  /**
   * The domain of an `x1` / `y1` sub-band taken from the data.
   *
   * Sub-bands are ordinal, so each distinct value needs a place of its own — an extent would keep
   * only the first and last, leaving every sub-band between them without a position.  Numeric
   * values keep the extent, since those can be laid out on a continuous scale.
   */
  #subBandDomain(value: (d: any) => any) {
    const values = chartDataArray(this.data).map(value);
    if (values.length > 0 && typeof values[0] === 'number') {
      return extent(values) as [number, number];
    }
    return unique(values);
  }

  /**
   * An explicit `x1Domain` / `y1Domain`, with the sub-bands of hidden series dropped.
   *
   * A sub-band belongs to a series only when it *names* one: `seriesLayout="group"` puts series
   * keys in this domain, while `x1` / `y1` as a data accessor puts data values in it (and the
   * implicit `default` series names nothing at all).  Filtering values that were never series
   * keys empties the domain, leaving the sub-band scale with nothing to position bars against.
   */
  #visibleSubBandDomain(domain: DomainType) {
    if (!Array.isArray(domain)) return domain;

    const seriesKeys = new Set(this.seriesState.series.map((s) => s.key));
    if (seriesKeys.size === 0) return domain;

    const visibleKeys = new Set(this.seriesState.visibleSeries.map((s) => s.key));
    return domain.filter((key: any) => !seriesKeys.has(key) || visibleKeys.has(key));
  }

  x1Domain = $derived.by(() => {
    if (this.props.x1Domain) {
      return this.#visibleSubBandDomain(this.props.x1Domain);
    }
    // `x1` names the sub-band dimension in the data; series keys only divide the band when
    // nothing else does
    if (this.x1) {
      return this.#subBandDomain(this.x1);
    }
    // Auto-derive for grouped series when x is the category axis
    if (this.seriesLayout === 'group' && this.valueAxis === 'y') {
      return this.seriesState.visibleSeries.map((s) => s.key);
    }
    return undefined;
  });
  y1Domain = $derived.by(() => {
    if (this.props.y1Domain) {
      return this.#visibleSubBandDomain(this.props.y1Domain);
    }
    // `y1` names the sub-band dimension in the data; series keys only divide the band when
    // nothing else does
    if (this.y1) {
      return this.#subBandDomain(this.y1);
    }
    // Auto-derive for grouped series when y is the category axis
    if (this.seriesLayout === 'group' && this.valueAxis === 'x') {
      return this.seriesState.visibleSeries.map((s) => s.key);
    }
    return undefined;
  });
  cDomain = $derived.by(() => {
    if (this.props.cDomain) return this.props.cDomain;
    // Read from the unfiltered rows: a category the legend hid keeps its place in the domain, or
    // the ordinal range would shift under the ones left and recolor them
    const values = chartDataArray(this.#sourceData).map(this.c);
    // Use extent for numeric values (continuous scales), unique for categorical (ordinal scales)
    if (values.length > 0 && typeof values[0] === 'number') {
      return extent(values) as [number, number];
    }
    return unique(values);
  });

  snappedPadding = $derived($state.snapshot(this.props.xPadding));

  /**
   * How much an isometric floor is scaled from the plot laid flat — refitted to the view as it
   * turns, so this changes with it — or `1` when flat.  What a size in pixels on the floor (a scale's
   * padding, a `Bin`'s cells) is measured against, so it stays the same share of the floor.
   */
  floorScale = $derived.by(() => {
    const floor = this.isometricFloor;
    if (!floor || !this.box.width || !this.box.height) return 1;
    return Math.max(floor.width / this.box.width, floor.height / this.box.height);
  });

  /** `xPadding` / `yPadding` on the floor, measured against it laid flat (see `floorScale`) */
  #xPadding = $derived(scaleFloorPadding(this.snappedPadding, this.floorScale));
  #yPadding = $derived(scaleFloorPadding(this.props.yPadding, this.floorScale));
  snappedExtents = $derived($state.snapshot(this.extents));

  xScale = $derived(
    createChartScale('x', {
      scale: this._xScaleProp,
      domain: this.xDomain,
      padding: this.#xPadding,
      nice: this.#niceNow('x'),
      reverse: this.props.xReverse ?? false,
      percentRange: this.props.percentRange ?? false,
      range: this._xScaleRange,
      height: this.height,
      width: this.width,
      extents: this.snappedExtents,
    })
  );

  xGet = $derived(createGetter(this.x, this.xScale));

  yScale = $derived(
    createChartScale('y', {
      scale: this._yScaleProp,
      domain: this.yDomain,
      padding: this.#yPadding,
      nice: this.#niceNow('y'),
      reverse: this.yReverse,
      percentRange: this.props.percentRange ?? false,
      range: this._yScaleRange,
      height: this.height,
      width: this.width,
      extents: this.filteredExtents,
    })
  );

  yGet = $derived(createGetter(this.y, this.yScale));

  /** Scale using the full (pre-transform) domain — used by BrushState for positioning */
  baseXScale = $derived(
    createChartScale('x', {
      scale: this._xScaleProp,
      domain: this._baseXDomain,
      padding: this.#xPadding,
      nice: this.xNice,
      reverse: this.props.xReverse ?? false,
      percentRange: this.props.percentRange ?? false,
      range: this.xRangeProp,
      height: this.height,
      width: this.width,
      extents: this.snappedExtents,
    })
  );

  baseYScale = $derived(
    createChartScale('y', {
      scale: this._yScaleProp,
      domain: this._baseYDomain,
      padding: this.#yPadding,
      nice: this.yNice,
      reverse: this.yReverse,
      percentRange: this.props.percentRange ?? false,
      range: this.yRangeProp,
      height: this.height,
      width: this.width,
      extents: this.filteredExtents,
    })
  );

  /**
   * Each axis with its whole domain in view, `xPadding` and `xNice` and all: what a `domain`
   * transform pans and zooms, so everything drawn moves with the pointer.  `null` for a band scale.
   */
  _domainAxisX = $derived(domainAxis(this.baseXScale, this.width, this.#xPadding));
  _domainAxisY = $derived(domainAxis(this.baseYScale, this.height, this.#yPadding));

  /**
   * Whether each axis runs back from the plot's far edge (as `y` does, up from the bottom), which a
   * `domain` transform's translate then does too
   */
  _domainReversed = $derived.by(() => {
    const reversed = (scale: AnyScale) => {
      const range = getRange(scale);
      return Number(range[0]) > Number(range[range.length - 1]);
    };
    return { x: reversed(this.baseXScale), y: reversed(this.baseYScale) };
  });

  zScale = $derived(
    createChartScale('z', {
      scale: this._zScaleProp,
      domain: this.zDomain,
      padding: this.props.zPadding,
      nice: this.props.zNice ?? false,
      reverse: this.props.zReverse ?? false,
      percentRange: this.props.percentRange ?? false,
      range: this.props.zRange,
      height: this.height,
      width: this.width,
      extents: this.filteredExtents,
    })
  );

  zGet = $derived(createGetter(this.z, this.zScale));

  /** Along `valueAxis="z"`, a row's stacked `[start, end]`, or `null` when nothing stacks */
  #zStack = $derived(
    this.valueAxis === 'z'
      ? (this.stackAccessorsFor({ stacksImplicitly: true })?.value ?? null)
      : null
  );

  /**
   * A row's `[base, top]` height off an `isometric` floor, in pixels.  From a mark's own `z` when
   * given (a number is pixels, and `[start, end]` floats it), else the chart's `z`: the row's
   * stack along `valueAxis="z"`, or a `[start, end]` value.
   */
  heightOf(d: any, z?: DataProp | [number, number]): [number, number] {
    if (Array.isArray(z)) return z;
    if (z != null) return [0, resolveDataProp(z, d, this.zScale, 0)];
    const value = this.#zStack?.(d) ?? this.z(d);
    const pixels = (v: unknown) => Number(this.zScale(Number(v) || 0)) || 0;
    return Array.isArray(value) ? [pixels(value[0]), pixels(value[1])] : [0, pixels(value)];
  }

  rScale = $derived(
    createChartScale('r', {
      scale: this._rScaleProp,
      domain: this.rDomain,
      padding: this.props.rPadding,
      nice: this.props.rNice ?? false,
      reverse: this.props.rReverse ?? false,
      percentRange: this.props.percentRange ?? false,
      range: this.props.rRange,
      height: this.height,
      width: this.width,
      extents: this.filteredExtents,
    })
  );

  rGet = $derived(createGetter(this.r, this.rScale));

  x1Scale = $derived.by(() => {
    // Explicit x1Range — existing behavior
    if (this.props.x1Range) {
      return createScale(
        this.props.x1Scale ?? autoScale(this.props.x1Domain, this.flatData, this.props.x1),
        this.x1Domain,
        this.props.x1Range,
        { xScale: this.xScale, width: this.width, height: this.height }
      );
    }
    // Auto-derive for grouped series when x is the category axis
    if (this.seriesLayout === 'group' && this.valueAxis === 'y' && this.x1Domain) {
      const groupPadding = this.props.groupPadding ?? 0;
      return createScale(
        scaleBand().padding(groupPadding),
        this.x1Domain,
        ({ xScale }: { xScale: AnyScale }) => [0, (xScale as any).bandwidth()],
        { xScale: this.xScale, width: this.width, height: this.height }
      );
    }
    return null;
  });

  x1Get = $derived(this.x1 ? createGetter(this.x1, this.x1Scale) : null);

  y1Scale = $derived.by(() => {
    // Explicit y1Range — existing behavior
    if (this.props.y1Range) {
      return createScale(
        this.props.y1Scale ?? autoScale(this.props.y1Domain, this.flatData, this.props.y1),
        this.y1Domain,
        this.props.y1Range,
        { yScale: this.yScale, width: this.width, height: this.height }
      );
    }
    // Auto-derive for grouped series when y is the category axis
    if (this.seriesLayout === 'group' && this.valueAxis === 'x' && this.y1Domain) {
      const groupPadding = this.props.groupPadding ?? 0;
      return createScale(
        scaleBand().padding(groupPadding),
        this.y1Domain,
        ({ yScale }: { yScale: AnyScale }) => [0, (yScale as any).bandwidth()],
        { yScale: this.yScale, width: this.width, height: this.height }
      );
    }
    return null;
  });

  y1Get = $derived(this.y1 ? createGetter(this.y1, this.y1Scale) : null);

  /**
   * Color scale marks resolve a categorical `fill` / `stroke` through: `cScale` / `cRange` when
   * configured, else the colors declared on `series`.
   *
   * Marks that instead treat this as a continuous ramp (`Contour`, `Density`, `Raster`) copy and
   * re-domain it — they skip an ordinal scale, since the series fallback means nothing re-domained.
   */
  cScale = $derived.by<AnyScale | null>(() => {
    if (this.props.cScale || this.props.cRange) {
      return createScale(this.props.cScale ?? scaleOrdinal(), this.cDomain, this.props.cRange, {
        width: this.width,
        height: this.height,
      });
    }
    return (this.seriesState?.cScale as AnyScale | null) ?? null;
  });

  cGet = $derived((d: any) => this.cScale?.(this.c(d)));

  xDomainPossiblyNice = $derived(this.xScale.domain());
  yDomainPossiblyNice = $derived(this.yScale.domain());
  zDomainPossiblyNice = $derived(this.zScale.domain());
  rDomainPossiblyNice = $derived(this.rScale.domain());

  /** Viewport range — always [0, width] / [height, 0] for layout components (axis, grid, etc).
   *  When band scale domain transform is active, xScale.range() is wider than the viewport,
   *  so we return the base scale's range instead. */
  xRange = $derived.by(() => {
    if (
      this.#transform?.mode === 'domain' &&
      (this.#transform.axis === 'x' || this.#transform.axis === 'both') &&
      isScaleBand(this._xScaleProp)
    ) {
      return getRange(this.baseXScale);
    }
    return getRange(this.xScale);
  });
  yRange = $derived.by(() => {
    if (
      this.#transform?.mode === 'domain' &&
      (this.#transform.axis === 'y' || this.#transform.axis === 'both') &&
      isScaleBand(this._yScaleProp)
    ) {
      return getRange(this.baseYScale);
    }
    return getRange(this.yScale);
  });
  zRange = $derived(getRange(this.zScale));
  rRange = $derived(getRange(this.rScale));

  aspectRatio = $derived(this.width / this.height);

  // Properties that come directly from props (not derived)
  get percentRange() {
    return this.props.percentRange ?? false;
  }
  get xNice() {
    if (this.props.xNice !== undefined) return this.props.xNice;
    // Auto-nice the value axis when valueAxis is explicitly set
    return this.props.valueAxis === 'x';
  }
  get yNice() {
    if (this.props.yNice !== undefined) return this.props.yNice;
    return this.props.valueAxis === 'y';
  }
  get zNice() {
    return this.props.zNice ?? false;
  }
  get rNice() {
    return this.props.rNice ?? false;
  }
  get xDomainSort() {
    return this.props.xDomainSort ?? false;
  }
  get yDomainSort() {
    return this.props.yDomainSort ?? false;
  }
  get zDomainSort() {
    return this.props.zDomainSort ?? false;
  }
  get rDomainSort() {
    return this.props.rDomainSort ?? false;
  }
  get xReverse() {
    return this.props.xReverse ?? false;
  }
  get zReverse() {
    return this.props.zReverse ?? false;
  }
  get rReverse() {
    return this.props.rReverse ?? false;
  }
  get xPadding() {
    return this.props.xPadding;
  }
  get yPadding() {
    return this.props.yPadding;
  }
  get zPadding() {
    return this.props.zPadding;
  }
  get rPadding() {
    return this.props.rPadding;
  }
  get cRange() {
    return this.props.cRange;
  }
  get x1Range() {
    return this.props.x1Range;
  }
  get y1Range() {
    return this.props.y1Range;
  }
  get xInterval() {
    return this.props.xInterval ?? null;
  }
  get yInterval() {
    return this.props.yInterval ?? null;
  }
  get radial() {
    return this.props.radial ?? false;
  }
  /** The chart's accessor for its value axis */
  get #valueProp() {
    const axis = this.valueAxis;
    return axis === 'y' ? this.props.y : axis === 'z' ? this.props.z : this.props.x;
  }

  get valueAxis() {
    return (
      this.props.valueAxis ??
      (this.props.yScale && isScaleBand(this.props.yScale)
        ? 'x'
        : this.props.xScale && isScaleBand(this.props.xScale)
          ? 'y'
          : 'y')
    );
  }

  // Fallback objects for when state hasn't been initialized yet
  static readonly #fallbackTooltip = {
    x: 0,
    y: 0,
    data: null,
    series: [],
    config: {},
    isHoveringTooltipArea: false,
    isHoveringTooltipContent: false,
    mode: 'manual' as const,
    show: () => {},
    hide: () => {},
  };

  /**
   * Stands in for `TransformState` until `TransformContext` has loaded, so a chart driven from the
   * outside doesn't have to wait for it.  Carries every method the transform documents — one that
   * is missing throws rather than doing nothing, which is the opposite of the point.
   */
  static readonly #fallbackTransform = {
    mode: 'none' as const,
    scale: 1,
    translate: { x: 0, y: 0 },
    moving: false,
    dragging: false,
    setScale: () => {},
    setTranslate: () => {},
    setScrollMode: () => {},
    reset: () => {},
    zoomIn: () => {},
    zoomOut: () => {},
    zoomTo: () => {},
    scaleTo: () => {},
    translateCenter: () => {},
    jumpTo: () => {},
    rotation: null,
    setRotation: () => {},
    resetRotation: () => {},
  };

  static readonly #fallbackSeries = {
    series: [],
    visibleSeries: [],
    highlightKey: null,
    highlightSource: null,
    setHighlight: () => {},
    isVisible: () => true,
    isHighlighted: () => false,
    isDefaultSeries: true,
    allSeriesData: [],
    allSeriesColors: [],
    cScale: null,
    selectedKeys: { current: [], isEmpty: () => true, isSelected: () => false },
  };

  static readonly #fallbackBrush = {
    x: [null, null] as BrushDomainType,
    y: [null, null] as BrushDomainType,
    active: false,
    axis: 'x' as const,
    handleSize: 0,
    range: { x: 0, y: 0, width: 0, height: 0 },
    reset: () => {},
    selectAll: () => {},
    move: () => {},
    // No selection yet, so nothing is excluded — matches an inactive brush
    contains: () => true,
  };

  // TODO: We also expose context states directly as well for `bind:` for each context (TooltipContext, GeoContext, etc).
  get tooltip() {
    return this.tooltipState ?? (ChartState.#fallbackTooltip as unknown as TooltipState);
  }
  get geo() {
    return this.geoState;
  }
  get brush() {
    return this.brushState ?? (ChartState.#fallbackBrush as unknown as BrushState);
  }
  get transform() {
    if (this.transformState) return this.transformState;
    if (!this.props.transform) return ChartState.#fallbackTransform as unknown as TransformState;
    return (this.#placeholderTransform ??= this.#createPlaceholderTransform());
  }

  /**
   * `transform` while `TransformContext` loads: where the chart opens (see `_initialTransform`),
   * with pan and zoom set on it meanwhile held for it to take up, rather than dropped.  Reports
   * `mode: 'none'` until there's a view to show other than the default.
   */
  #createPlaceholderTransform(): TransformState {
    const chart = this;
    const mode = () => chart.props.transform?.mode ?? 'none';
    const view = (): TransformView => {
      const pending = chart.#pendingTransform;
      const start = mode() === 'projection' ? chart.#projectionStart() : chart.#transform;
      return {
        scale: pending?.scale ?? start?.scale ?? 1,
        translate: pending?.translate ?? start?.translate ?? { x: 0, y: 0 },
      };
    };
    const call = (made: (transform: TransformState) => void) => {
      if (mode() !== 'none') chart.#pendingCalls.push(made);
    };
    const hold = (next: Partial<TransformView>) => {
      if (mode() === 'none') return;
      // (After any calls still to be made)
      if (chart.#pendingCalls.length) return call((transform) => transform.jumpTo(next));
      // (Not followed by an effect holding it, which would run again for what it set)
      chart.#pendingTransform = { ...untrack(() => chart.#pendingTransform), ...next };
    };
    return {
      ...ChartState.#fallbackTransform,
      get mode() {
        return chart.#transform?.mode ?? 'none';
      },
      get scale() {
        return view().scale;
      },
      get translate() {
        return view().translate;
      },
      get targetScale() {
        return view().scale;
      },
      get targetTranslate() {
        return view().translate;
      },
      setScale: (scale: number) => hold({ scale }),
      setTranslate: (translate: { x: number; y: number }) => hold({ translate }),
      jumpTo: hold,
      zoomTo: (...args: [any, any?, TransformFitOptions?]) => {
        const [center, rect, options] = args;
        // (A map is only measured, and a projection only moved, by the loaded transform)
        if (!('x' in center) || mode() === 'projection' || chart.#pendingCalls.length) {
          return call((transform) => transform.zoomTo(...args));
        }
        const domain = mode() === 'domain';
        const { scale, translate } = untrack(view);
        hold(
          fitView(
            center,
            rect,
            { width: chart.width, height: chart.height },
            {
              ...options,
              // (A `canvas` zoom enlarges what's drawn, where it was)
              from: domain ? { scale, translate } : { scale: 1, translate: { x: 0, y: 0 } },
              scale,
              scaleExtent: chart._transformScaleExtent,
              reversed: domain ? chart._domainReversed : undefined,
            }
          )
        );
      },
      setRotation: (rotation: { x: number; y: number }) =>
        call((transform) => transform.setRotation(rotation)),
      resetRotation: () => {
        // (Only those calls could have turned it yet)
        if (chart.#pendingCalls.length) call((transform) => transform.resetRotation());
      },
      reset: () => {
        chart.#pendingTransform = null;
        chart.#pendingCalls = [];
      },
    } as unknown as TransformState;
  }

  /** Where a `projection` transform starts: as the projection's props place it, in its own units */
  #projectionStart(): Partial<TransformView> | undefined {
    const { untransformedProjection: projection, transformApply: apply, props } = this.geoState;
    if (!projection) return undefined;
    const [x, y] = projection.translate();
    return {
      scale: apply.scale ? projection.scale() : undefined,
      translate: apply.translate
        ? { x, y }
        : apply.rotation && props.rotate
          ? { x: props.rotate.yaw, y: props.rotate.pitch }
          : undefined,
    };
  }

  /**
   * Pan / zoom set before `TransformContext` loaded, for it to take up (once) — or a
   * `zoomToBrush()` from then, which `transform.initial` would otherwise fit over
   */
  _takePendingTransform(): Partial<TransformView> | null {
    const pending = this.#pendingTransform;
    this.#pendingTransform = null;
    if (pending) return pending;
    if (this.#initialZoom && this.props.transform?.initial) return this._initialTransform ?? null;
    return null;
  }

  /** Calls made before `TransformContext` loaded, for it to make (once) */
  _takePendingCalls() {
    const calls = this.#pendingCalls;
    this.#pendingCalls = [];
    return calls;
  }

  get series() {
    return this.seriesState ?? (ChartState.#fallbackSeries as unknown as SeriesState<TData, any>);
  }

  /**
   * Zoom the chart to a brushed region, converting the selection to transform scale/translate.
   * Used by integrated brush mode when `transform.mode === 'domain'`.
   */
  zoomToBrush(brush: { x: BrushDomainType; y: BrushDomainType }, axis: 'x' | 'y' | 'both' = 'x') {
    // `TransformContext` is imported lazily, so a zoom requested as the chart mounts (restoring a
    // saved range, say) has nothing to drive yet.  Hold it as the initial transform instead, which
    // the domain already renders with and `TransformContext` adopts when it arrives.
    if (!this.transformState) {
      this.#initialZoom = { brush, axis };
      return;
    }

    const transform = transformForBrush(brush, axis, this.#brushedAxes());
    if (!transform) return;

    this.transform.setScale(transform.scale);

    // `setScale` clamps to `scaleExtent`, so the translate follows the scale we got rather than the
    // one we asked for, or it would push the view past where it belongs
    this.transform.setTranslate(
      transform.translateAt(this.transform.targetScale ?? transform.scale)
    );
  }

  get config() {
    return {
      x: this.props.x,
      y: this.props.y,
      z: this.props.z,
      r: this.props.r,
      c: this.props.c,
      x1: this.props.x1,
      y1: this.props.y1,
      xDomain: this._xDomain,
      yDomain: this._yDomain,
      zDomain: this.props.zDomain,
      rDomain: this.props.rDomain,
      x1Domain: this.props.x1Domain,
      y1Domain: this.props.y1Domain,
      cDomain: this.props.cDomain,
      xRange: this.props.xRange,
      yRange: this.props.yRange,
      zRange: this.props.zRange,
      rRange: this.props.rRange,
      cRange: this.props.cRange,
      x1Range: this.props.x1Range,
      y1Range: this.props.y1Range,
    };
  }
}
