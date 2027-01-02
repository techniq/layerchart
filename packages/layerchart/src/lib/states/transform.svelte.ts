import { untrack } from 'svelte';
import type { GeoPermissibleObjects, GeoProjection } from 'd3-geo';
import type { MotionProp } from '$lib/utils/motion.svelte.js';
import {
  createControlledMotion,
  createMotionTracker,
  parseMotionProp,
} from '$lib/utils/motion.svelte.js';
import { localPoint } from '@layerstack/utils';
import { geoDomainObject, type GeoDomain } from '$lib/utils/geoDomain.js';
import { applyMatrix, invertMatrix } from '$lib/utils/isometric.js';
import type { ChartState } from './chart.svelte.js';
import {
  fitView,
  resolveInitialView,
  type TransformFitOptions,
  type TransformInitialArgs,
  type TransformView,
} from '$lib/utils/transformFit.js';

export type {
  TransformFitAlign,
  TransformFitOptions,
  TransformInitialArgs,
  TransformView,
} from '$lib/utils/transformFit.js';

export type TransformMode = 'canvas' | 'domain' | 'projection' | 'none';
export type TransformScrollMode = 'scale' | 'translate' | 'none';
export type ScrollActivationKey = 'meta' | 'alt' | 'control' | 'shift';

export const DEFAULT_TRANSLATE = { x: 0, y: 0 };

/** What a click acts on, so a double click on it doesn't also zoom */
const INTERACTIVE =
  'a, button, input, select, textarea, label, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"]';

/** What a drag moves: the content (`translate`), or the view it's seen from (`rotate`) */
export type TransformDrag = 'translate' | 'rotate';
export const DEFAULT_SCALE = 1;

export type TransformAxis = 'x' | 'y' | 'both';

export type TransformConstraint = {
  scale: number;
  translate: { x: number; y: number };
  /**
   * The view's rotation (see `initialRotation`), when there's one to turn.  Return a new one to
   * limit how far a drag turns it.
   */
  rotation?: { x: number; y: number } | null;
};

export type TransformDetails = {
  scale: number;
  translate: { x: number; y: number };
  /** The view's rotation, when there's one to turn (see `initialRotation`) */
  rotation: { x: number; y: number } | null;
};

export type InertiaOptions = {
  /** Decay factor controlling how far inertia carries. Higher = further. Default: 0.99 */
  decay?: number;
  /** Minimum velocity (px/ms) to trigger inertia. Default: 0.1 */
  minVelocity?: number;
  /** Maximum velocity (px/ms) to cap inertia. Prevents wild throws. Default: Infinity (no cap) */
  maxVelocity?: number;
  /** Time window (ms) to measure velocity from recent pointer movement. Default: 160 */
  velocityWindow?: number;
};

export type TransformStateOptions = {
  mode?: TransformMode;
  axis?: TransformAxis;
  motion?: MotionProp;
  processTranslate?: (
    x: number,
    y: number,
    deltaX: number,
    deltaY: number
  ) => { x: number; y: number };
  disablePointer?: boolean;
  scrollMode?: TransformScrollMode;
  clickDistance?: number;
  initialTranslate?: { x: number; y: number };
  initialScale?: number;

  /**
   * Where the view opens, and where `reset()` returns to, worked out once the chart has a size:
   * ex. `({ fit }) => fit(bounds, { padding: 16 })` to open on all of a layout.  Takes the place of
   * `initialScale` / `initialTranslate`.
   *
   * Run again when what it reads changes (ex. new data), easing there, but not when the chart is
   * resized, which would undo the reader's pan and zoom; `reset()` fits the size it's at then.
   */
  initial?: (args: TransformInitialArgs) => Partial<TransformView> | null | undefined;

  onTransform?: (details: TransformDetails) => void;
  ondragstart?: () => void;
  ondragend?: () => void;

  /**
   * The view's starting rotation, ex. an `isometric` chart's `rotate` (`x`) and `tilt` (`y`) in
   * degrees.  `null` for none, where `drag: 'rotate'` pans.
   */
  initialRotation?: { x: number; y: number } | null;

  /** Turn the rotation by a drag of `deltaX` / `deltaY` pixels.  Default: one degree a pixel */
  processRotate?: (
    x: number,
    y: number,
    deltaX: number,
    deltaY: number
  ) => { x: number; y: number };

  /**
   * The translate keeping the view turning about what's in the middle of it, as a drag turns the
   * view `from` one rotation `to` another from `translate` at `scale`.  Default: the translate
   * holds, so the view turns about whatever it was laid out around.
   */
  pivotRotate?: (
    from: { x: number; y: number },
    to: { x: number; y: number },
    translate: { x: number; y: number },
    scale: number
  ) => { x: number; y: number };

  /**
   * What a drag does: move the content (`'translate'`) or turn the view (`'rotate'`).  Holding
   * `dragSwitchKey` does the other.
   * @default 'translate'
   */
  drag?: TransformDrag;

  /**
   * Held as a drag starts, switches it to whichever of `translate` / `rotate` `drag` isn't.
   * @default 'shift'
   */
  dragSwitchKey?: ScrollActivationKey;

  /** Enable inertia (momentum) after drag release. Pass `true` for defaults or an options object. */
  inertia?: boolean | InertiaOptions;

  /**
   * Enable two-finger pinch-to-zoom (and simultaneous pan) on touch devices.
   * Trackpad pinch (wheel + ctrl) is always supported when `scrollMode` is not `none`.
   * Default: `true`
   */
  pinch?: boolean;

  /**
   * Require a modifier key to be held for scroll/wheel to activate zoom/pan, leaving a plain
   * scroll to scroll the page.  A trackpad pinch (a wheel with the control key held) zooms either
   * way.  Default: no key required.
   */
  scrollActivationKey?: ScrollActivationKey;

  /** Min/max scale factor [minScale, maxScale]. Default: no limit. */
  scaleExtent?: [number, number];

  /** Translate bounds [[minX, minY], [maxX, maxY]]. Default: no limit. */
  translateExtent?: [[number, number], [number, number]];

  /**
   * How far a drag turns the view, in degrees: [[minRotate, minTilt], [maxRotate, maxTilt]].
   * Default: no limit.
   */
  rotationExtent?: [[number, number], [number, number]];

  /** Min/max turn [minRotate, maxRotate], in degrees.  Overrides `rotationExtent`'s. */
  rotateExtent?: [number, number];

  /** Min/max tilt [minTilt, maxTilt], in degrees.  Overrides `rotationExtent`'s. */
  tiltExtent?: [number, number];

  /**
   * Custom constraint function called after every transform update.
   * Return corrected scale/translate (and, as a drag turns the view, rotation) values.
   * Called after scaleExtent, translateExtent, and the rotation extents are applied.
   */
  constrain?: (transform: TransformConstraint) => TransformConstraint;
};

/** What scrolling does in `mode` when `scrollMode` isn't set: zoom a domain, else nothing */
export function defaultScrollMode(mode: TransformMode): TransformScrollMode {
  return mode === 'domain' ? 'scale' : 'none';
}

/** Where a projection draws the first of `geojson`'s coordinates that it does, or `null` */
function projectedPlace(projection: GeoProjection, geojson: any): { x: number; y: number } | null {
  if (typeof geojson?.[0] === 'number') {
    const point = projection(geojson as [number, number]);
    return point && { x: point[0], y: point[1] };
  }
  const parts = Array.isArray(geojson)
    ? geojson
    : (geojson?.features ?? geojson?.geometries ?? [geojson?.geometry ?? geojson?.coordinates]);
  for (const part of parts) {
    const place = part && projectedPlace(projection, part);
    if (place) return place;
  }
  return null;
}

/**
 * Where a projection draws `geojson`: the middle of its box, and its size (none for a `Point`, or
 * anything else all in one place), or `null` where it isn't drawn.  Measured by fitting the
 * projection to it, then put back as it was, rather than bringing in `geoPath` for charts without a
 * map.
 */
function projectedBox(projection: GeoProjection, geojson: GeoPermissibleObjects) {
  const placed = () => {
    const center = projectedPlace(projection, geojson);
    return center && { center, rect: undefined };
  };
  const geometry = 'geometry' in geojson ? geojson.geometry : geojson;
  if (geometry?.type === 'Point') return placed();
  if (!('fitSize' in projection)) return null;

  const scale = projection.scale();
  const translate = projection.translate();
  const fitted = projection.fitSize([1, 1], geojson);
  const k = fitted.scale() / scale;
  const [x, y] = fitted.translate();
  const width = scale / projection.fitWidth(1, geojson).scale();
  const height = scale / projection.fitHeight(1, geojson).scale();
  projection.scale(scale).translate(translate);

  // All in one place, there's nothing to fit to (but for rounding, ex. a circle of no radius)
  if (width >= 0 && height >= 0 && Math.max(width, height) < scale * 1e-12) return placed();

  const center = {
    x: translate[0] + (0.5 - x) / k,
    y: translate[1] + (0.5 - y) / k,
  };
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return null;
  return { center, rect: { width, height } };
}

export class TransformState {
  // Context reference
  ctx: ChartState | null;

  // Options
  /** Reactive, so a chart can switch it without remounting */
  mode = $state<TransformMode>('none');
  axis: TransformAxis;
  processTranslate?: (
    x: number,
    y: number,
    deltaX: number,
    deltaY: number
  ) => {
    x: number;
    y: number;
  };
  disablePointer: boolean;
  clickDistance: number;
  initialTranslate: { x: number; y: number };
  initialScale: number;
  initial: TransformStateOptions['initial'];
  onTransform: (details: TransformDetails) => void;
  processRotate?: (
    x: number,
    y: number,
    deltaX: number,
    deltaY: number
  ) => { x: number; y: number };
  pivotRotate?: (
    from: { x: number; y: number },
    to: { x: number; y: number },
    translate: { x: number; y: number },
    scale: number
  ) => { x: number; y: number };
  dragSwitchKey: ScrollActivationKey;
  ondragstart: () => void;
  ondragend: () => void;
  scrollActivationKey: ScrollActivationKey | undefined;
  scaleExtent: [number, number] | undefined;
  translateExtent: [[number, number], [number, number]] | undefined;
  rotationExtent: [[number, number], [number, number]] | undefined;
  rotateExtent: [number, number] | undefined;
  tiltExtent: [number, number] | undefined;
  constrain: ((transform: TransformConstraint) => TransformConstraint) | undefined;
  inertia: {
    enabled: boolean;
    decay: number;
    minVelocity: number;
    maxVelocity: number;
    velocityWindow: number;
  };
  pinch: boolean;

  // State
  /** What a drag does, unless `dragSwitchKey` is held */
  drag = $state<TransformDrag>('translate');
  /** Where the view starts turned to, or `null` when there's no view to turn */
  initialRotation = $state<{ x: number; y: number } | null>(null);
  pointerDown = $state(false);
  dragging = $state(false);
  pinching = $state(false);
  scrollMode = $state<TransformScrollMode>('none');
  startPoint = $state({ x: 0, y: 0 });
  startTranslate = $state({ x: 0, y: 0 });
  startRotation = { x: 0, y: 0 };
  /** What the drag in progress moves, settled as it starts */
  private _dragging: TransformDrag = 'translate';
  /**
   * The gesture just released was a drag (or pinch), so the `click` the browser fires after
   * `pointerup` is swallowed rather than reaching what's under the pointer (see `onClickCapture`)
   */
  private _suppressClick = false;
  /**
   * When the last drag (or pinch) was released.  The browser counts quick presses near each other
   * as a double click even when they drag, so two quick drags would otherwise zoom in.
   */
  private _dragEndedAt = -Infinity;

  // Velocity tracking for inertia
  private _pointerSamples: { x: number; y: number; t: number }[] = [];

  // Active pointers (by `pointerId`), used to detect multi-touch pinch gestures
  private _pointers = new Map<number, { x: number; y: number }>();

  // Gesture reference captured when a pinch begins (null when not pinching)
  private _pinchStart: {
    distance: number;
    midpoint: { x: number; y: number };
    scale: number;
    translate: { x: number; y: number };
  } | null = null;

  // Motion controllers (internal)
  private _translate: ReturnType<typeof createControlledMotion<{ x: number; y: number }>>;
  private _scale: ReturnType<typeof createControlledMotion<number>>;
  private _rotation: ReturnType<typeof createControlledMotion<{ x: number; y: number }>>;
  private _translating: ReturnType<typeof createMotionTracker>;
  private _scaling: ReturnType<typeof createMotionTracker>;

  constructor(ctx: ChartState | null, options: TransformStateOptions = {}) {
    this.ctx = ctx;

    // Initialize options with defaults
    this.mode = options.mode ?? 'none';
    this.axis = options.axis ?? 'both';
    this.processTranslate = options.processTranslate;
    this.disablePointer = options.disablePointer ?? false;
    this.clickDistance = options.clickDistance ?? 10;
    this.initialTranslate = options.initialTranslate ?? DEFAULT_TRANSLATE;
    this.initialScale = options.initialScale ?? DEFAULT_SCALE;
    this.onTransform = options.onTransform ?? (() => {});
    this.initialRotation = options.initialRotation ?? null;
    this.processRotate = options.processRotate;
    this.pivotRotate = options.pivotRotate;
    this.drag = options.drag ?? 'translate';
    this.dragSwitchKey = options.dragSwitchKey ?? 'shift';
    this.ondragstart = options.ondragstart ?? (() => {});
    this.ondragend = options.ondragend ?? (() => {});
    this.scrollActivationKey = options.scrollActivationKey;
    this.scaleExtent = options.scaleExtent;
    this.translateExtent = options.translateExtent;
    this.rotationExtent = options.rotationExtent;
    this.rotateExtent = options.rotateExtent;
    this.tiltExtent = options.tiltExtent;
    this.constrain = options.constrain;
    this.pinch = options.pinch ?? true;

    this.initial = options.initial;
    const fitted = this.resolveInitial();
    if (fitted) {
      this.initialScale = fitted.scale;
      this.initialTranslate = fitted.translate;
    }

    // Inertia
    const inertiaOpt = options.inertia;
    if (inertiaOpt === true) {
      this.inertia = {
        enabled: true,
        decay: 0.99,
        minVelocity: 0.1,
        maxVelocity: Infinity,
        velocityWindow: 160,
      };
    } else if (typeof inertiaOpt === 'object') {
      this.inertia = {
        enabled: true,
        decay: inertiaOpt.decay ?? 0.99,
        minVelocity: inertiaOpt.minVelocity ?? 0.1,
        maxVelocity: inertiaOpt.maxVelocity ?? Infinity,
        velocityWindow: inertiaOpt.velocityWindow ?? 160,
      };
    } else {
      this.inertia = {
        enabled: false,
        decay: 0.99,
        minVelocity: 0.1,
        maxVelocity: Infinity,
        velocityWindow: 160,
      };
    }
    this.scrollMode = options.scrollMode ?? defaultScrollMode(this.mode);

    // Initialize motion controllers
    const resolvedMotion = parseMotionProp(options.motion);
    this._translate = createControlledMotion(this.initialTranslate, resolvedMotion);
    this._scale = createControlledMotion(this.initialScale, resolvedMotion);
    this._rotation = createControlledMotion(this.initialRotation ?? { x: 0, y: 0 }, resolvedMotion);
    this._translating = createMotionTracker();
    this._scaling = createMotionTracker();

    // Notify on transform changes
    $effect(() => {
      const scale = this._scale.current;
      const translate = this._translate.current;
      this._rotation.current;
      untrack(() => {
        this.onTransform({ scale, translate, rotation: this.rotation });
      });
    });
  }

  private _applyTranslate(x: number, y: number, deltaX: number, deltaY: number) {
    if (this.processTranslate) return this.processTranslate(x, y, deltaX, deltaY);
    // On an isometric floor, the movement across it
    const inverse = this.#floorInverse();
    if (inverse)
      ({ x: deltaX, y: deltaY } = applyMatrix(
        { ...inverse, e: 0, f: 0 },
        { x: deltaX, y: deltaY }
      ));
    if (this.mode === 'domain') {
      // An axis running back from the plot's far edge (as `y` does, up from the bottom) translates
      // along it, against the screen
      const reversed = this.ctx?._domainReversed;
      return {
        x: this.axis === 'y' ? 0 : x + (reversed?.x ? -deltaX : deltaX),
        y: this.axis === 'x' ? 0 : y + (reversed?.y ? -deltaY : deltaY),
      };
    }
    return { x: x + deltaX, y: y + deltaY };
  }

  /** Clamp scale and translate using scaleExtent, translateExtent, and custom constrain. */
  private _clampScale(value: number): number {
    if (this.scaleExtent) {
      value = Math.max(this.scaleExtent[0], Math.min(this.scaleExtent[1], value));
    }
    return value;
  }

  /** A scale within `scaleExtent`, and as far as `constrain` lets it (ex. a domain's `minRange`) */
  private _constrainScale(value: number): number {
    return this._applyConstraints(value, this._translate.current).scale;
  }

  private _clampTranslate(point: { x: number; y: number }): { x: number; y: number } {
    let { x, y } = point;
    if (this.translateExtent) {
      const [[minX, minY], [maxX, maxY]] = this.translateExtent;
      x = Math.max(minX, Math.min(maxX, x));
      y = Math.max(minY, Math.min(maxY, y));
    }
    return { x, y };
  }

  private _applyConstraints(
    scale: number,
    translate: { x: number; y: number }
  ): { scale: number; translate: { x: number; y: number } } {
    scale = this._clampScale(scale);
    translate = this._clampTranslate(translate);
    if (this.constrain) {
      const constrained = this.constrain({ scale, translate, rotation: this.rotation });
      scale = constrained.scale;
      translate = constrained.translate;
    }
    return { scale, translate };
  }

  /** Clamp a rotation a drag turns to, using the rotation extents and custom constrain. */
  private _constrainRotation(rotation: { x: number; y: number }): { x: number; y: number } {
    const [[minX, minY], [maxX, maxY]] = this.rotationExtent ?? [
      [-Infinity, -Infinity],
      [Infinity, Infinity],
    ];
    const [x0, x1] = this.rotateExtent ?? [minX, maxX];
    const [y0, y1] = this.tiltExtent ?? [minY, maxY];
    rotation = {
      x: Math.max(x0, Math.min(x1, rotation.x)),
      y: Math.max(y0, Math.min(y1, rotation.y)),
    };
    if (this.constrain) {
      const constrained = this.constrain({
        scale: this._scale.current,
        translate: this._translate.current,
        rotation,
      });
      rotation = constrained.rotation ?? rotation;
    }
    return rotation;
  }

  /**
   * Motion options which apply the change immediately (used while following a pointer/wheel gesture)
   */
  private _instantMotion(motion: { type: string }) {
    return motion.type === 'spring'
      ? { instant: true }
      : motion.type === 'tween'
        ? { duration: 0 }
        : undefined;
  }

  /**
   * On an isometric chart, the inverse of its view.  A domain is measured, and a projection drawn,
   * across the flat floor, so in those modes the pointer is mapped back onto it.  (A canvas zoom
   * scales the drawing as seen.)
   */
  #floorInverse() {
    const m =
      this.mode === 'domain' || this.mode === 'projection'
        ? (this.ctx?.isometricMatrix ?? this.ctx?._viewFloorMatrix)
        : null;
    return m ? invertMatrix(m) : null;
  }

  /**
   * A container point where the transform measures it: on the flat floor of an isometric chart
   * (domain and projection modes), and in domain mode along each axis from where it starts (up from
   * the bottom, for a `y` that runs up it).  This ensures zooming targets the correct position under the cursor/gesture.
   */
  private _domainPoint(point: { x: number; y: number }) {
    if (!this.ctx) return point;
    const { top, left } = this.ctx.padding;
    const inverse = this.#floorInverse();
    if (inverse) {
      const floor = applyMatrix(inverse, { x: point.x - left, y: point.y - top });
      point = { x: floor.x + left, y: floor.y + top };
    }
    if (this.mode !== 'domain') return point;
    const { width, height, _domainReversed: reversed } = this.ctx;
    return {
      x: reversed.x ? left + width - (point.x - left) : point.x,
      y: reversed.y ? top + height - (point.y - top) : point.y,
    };
  }

  // Derived state
  get moving() {
    return this.dragging || this.pinching || this._translating.current || this._scaling.current;
  }

  /**
   * Where the transform is settling, rather than where it is.
   *
   * `scale` / `translate` follow the animation, which is what rendering wants — but anything
   * *sharing* the position wants the value it will come to rest at, or it shares every frame the
   * animation passes through.
   */
  get targetScale() {
    return this._scale.target;
  }

  get targetTranslate() {
    return this._translate.target;
  }

  // Public getters and setters for scale and translate
  get scale() {
    return this._scale.current;
  }

  set scale(value: number) {
    this.setScale(value);
  }

  get translate() {
    return this._translate.current;
  }

  /** The view's rotation (see `initialRotation`), or `null` when there's no view to turn */
  get rotation() {
    return this.initialRotation ? this._rotation.current : null;
  }

  setRotation(value: { x: number; y: number }, options?: Parameters<typeof this._rotation.set>[1]) {
    this._rotation.set(value, options);
  }

  /** Back to the initial rotation, eased by `motion` unless `instant` */
  resetRotation({ instant = false }: { instant?: boolean } = {}) {
    if (!this.initialRotation) return;
    if (instant) {
      this._rotation.set(this.initialRotation, this._instantMotion(this._rotation));
    } else {
      this._rotation.target = this.initialRotation;
    }
  }

  set translate(point: { x: number; y: number }) {
    this.setTranslate(point);
  }

  setScrollMode(mode: TransformScrollMode) {
    this.scrollMode = mode;
  }

  /**
   * The view `initial` opens at, at the chart's size now (without following it), or `null` without
   * one
   */
  resolveInitial(): TransformView | null {
    const initial = this.initial;
    const ctx = this.ctx;
    if (!initial || !ctx) return null;
    const size = untrack(() => ({ width: ctx.width, height: ctx.height }));
    return resolveInitialView(
      initial,
      size,
      this.scaleExtent,
      this.mode === 'domain' ? this.ctx?._domainReversed : undefined
    );
  }

  /**
   * Straight to `view`, without easing — for one set on the chart before the transform had loaded
   */
  jumpTo(view: Partial<TransformView>) {
    const { scale, translate } = this._applyConstraints(
      view.scale ?? this._scale.current,
      view.translate ?? this._translate.current
    );
    this._scale.set(scale, this._instantMotion(this._scale));
    this._translate.set(translate, this._instantMotion(this._translate));
  }

  /** Make `calls` held from before the transform had loaded, without easing */
  _replay(calls: ((transform: TransformState) => void)[]) {
    for (const call of calls) {
      call(this);
      this.jumpTo({ scale: this._scale.target, translate: this._translate.target });
      this._rotation.set(this._rotation.target, this._instantMotion(this._rotation));
    }
  }

  /**
   * Back to the initial translate and scale, eased by `motion` unless `instant`.  With `initial`,
   * fitted to the chart's size now.
   */
  reset({ instant = false }: { instant?: boolean } = {}) {
    const fitted = untrack(() => this.resolveInitial());
    if (fitted) {
      this.initialScale = fitted.scale;
      this.initialTranslate = fitted.translate;
    }
    this.resetRotation({ instant });
    if (instant) {
      this._translate.set(this.initialTranslate, this._instantMotion(this._translate));
      this._scale.set(this.initialScale, this._instantMotion(this._scale));
      return;
    }
    this._translate.target = this.initialTranslate;
    this._scale.target = this.initialScale;
  }

  /**
   * The middle of the plot area from the container's top-left, for the zoom buttons.  Uses `box`,
   * as an isometric chart's floor makes `width` / `height` smaller.
   */
  #plotCenter(ctx: ChartState) {
    return {
      x: ctx.padding.left + ctx.box.width / 2,
      y: ctx.padding.top + ctx.box.height / 2,
    };
  }

  zoomIn() {
    if (!this.ctx) return;
    this.scaleTo(1.25, this.#plotCenter(this.ctx));
  }

  zoomOut() {
    if (!this.ctx) return;
    this.scaleTo(0.8, this.#plotCenter(this.ctx));
  }

  translateCenter() {
    // A canvas zoom scales about the plot's top-left, so recentre while keeping the zoom.  A
    // projection's translate is already relative to its fit.
    if (this.mode === 'canvas' && this.ctx) {
      const k = this._scale.target;
      this._translate.target = {
        x: (this.ctx.box.width / 2) * (1 - k),
        y: (this.ctx.box.height / 2) * (1 - k),
      };
      return;
    }
    this._translate.target = { x: 0, y: 0 };
  }

  /**
   * Bring `rect` (centred on `center`, in the marks' own coordinates) into view, or without one,
   * pan `center` into the middle at the current zoom.  `options` keep room clear around it
   * (`padding`), fit only one side (`fit`), place it other than centred (`align`) and cap the zoom
   * (`maxScale`).
   */
  zoomTo(
    center: { x: number; y: number },
    rect?: { width: number; height: number },
    options?: TransformFitOptions
  ): void;
  /**
   * Bring part of a map into view: GeoJSON (ex. a feature), the area between two corners, or that
   * `radius` degrees around a `center`.  A `Point` is panned to at the current zoom.  (Not on a globe,
   * which turns rather than pans.)
   */
  zoomTo(domain: GeoDomain, options?: TransformFitOptions): void;
  zoomTo(
    target: { x: number; y: number } | GeoDomain,
    rectOrOptions?: { width: number; height: number } | TransformFitOptions,
    options: TransformFitOptions = {}
  ) {
    const ctx = this.ctx;
    if (!ctx) return;
    const projected = this.mode === 'projection';
    if (projected && !ctx.geo.transformApply.translate) return;

    let center: { x: number; y: number };
    let rect: { width: number; height: number } | undefined;
    if (!('x' in target)) {
      const { projection } = ctx.geo;
      const box = projection && projectedBox(projection, geoDomainObject(target));
      if (!box) return;
      ({ center, rect } = box);
      options = (rectOrOptions as TransformFitOptions | undefined) ?? {};
    } else {
      center = target;
      rect = rectOrOptions as { width: number; height: number } | undefined;
    }

    // A projection's or a domain's marks are drawn where it has them panned and zoomed to now (a
    // projection's `maxScale` being of the scale it opens at)
    const domain = this.mode === 'domain';
    const { maxScale } = options;
    const fitted = fitView(
      center,
      rect,
      { width: ctx.width, height: ctx.height },
      {
        ...options,
        from:
          projected || domain
            ? { scale: this._scale.current, translate: this._translate.current }
            : { scale: 1, translate: { x: 0, y: 0 } },
        scale: this._scale.target,
        scaleExtent: this.scaleExtent,
        maxScale: maxScale != null && projected ? maxScale * this.initialScale : maxScale,
        reversed: domain ? ctx._domainReversed : undefined,
      }
    );

    const constrained = this._applyConstraints(fitted.scale, fitted.translate);

    this._translate.target = constrained.translate;

    if (rect) {
      this._scale.target = constrained.scale;
    }
  }

  setTranslate(
    point: { x: number; y: number },
    options?: Parameters<typeof this._translate.set>[1]
  ) {
    // (By the scale it's easing to, which this goes with)
    const constrained = this._applyConstraints(this._scale.target, point);
    this._translating.handle(this._translate.set(constrained.translate, options));
  }

  setScale(value: number, options?: Parameters<typeof this._scale.set>[1]) {
    const clamped = this._constrainScale(value);
    this._scaling.handle(this._scale.set(clamped, options));
  }

  scaleTo(
    value: number,
    point: { x: number; y: number },
    options: Parameters<typeof this._scale.set>[1] | undefined = undefined
  ) {
    if (!this.ctx) return;

    point = this._domainPoint(point);

    const currentScale = this._scale.current;
    const newScale = this._constrainScale(this._scale.current * value);
    this.setScale(newScale, options);

    // Translate towards point (ex. mouse cursor/center) while zooming in/out
    if (!this.processTranslate) {
      const invertTransformPoint = {
        x: (point.x - this.ctx.padding.left - this._translate.current.x) / currentScale,
        y: (point.y - this.ctx.padding.top - this._translate.current.y) / currentScale,
      };
      const newTranslate = {
        x: point.x - this.ctx.padding.left - invertTransformPoint.x * newScale,
        y: point.y - this.ctx.padding.top - invertTransformPoint.y * newScale,
      };

      // Constrain translate to active axis in domain mode
      if (this.mode === 'domain') {
        if (this.axis === 'x') newTranslate.y = 0;
        if (this.axis === 'y') newTranslate.x = 0;
      }

      this.setTranslate(newTranslate, options);
    }
  }

  /** Continue receiving events for a pointer after it leaves the element */
  private _capturePointer(e: PointerEvent & { currentTarget: HTMLElement }) {
    try {
      e.currentTarget?.setPointerCapture(e.pointerId);
    } catch {
      // Pointer is no longer active
    }
  }

  /** The two oldest active pointers, if a pinch gesture is possible */
  private _pinchPoints() {
    if (this._pointers.size < 2) return null;
    const [a, b] = [...this._pointers.values()];
    return [a, b] as const;
  }

  /** Distance between pinch pointers, restricted to the active axis in domain mode */
  private _pinchDistance(a: { x: number; y: number }, b: { x: number; y: number }) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (this.mode === 'domain') {
      if (this.axis === 'x') return Math.abs(dx);
      if (this.axis === 'y') return Math.abs(dy);
    }
    return Math.hypot(dx, dy);
  }

  /** Capture the current scale/translate as the reference for the (re)starting pinch gesture */
  private _startPinch() {
    const points = this._pinchPoints();
    if (!points) return;

    const distance = this._pinchDistance(points[0], points[1]);
    if (distance === 0) return;

    this._pinchStart = {
      distance,
      midpoint: {
        x: (points[0].x + points[1].x) / 2,
        y: (points[0].y + points[1].y) / 2,
      },
      scale: this._scale.current,
      translate: this._translate.current,
    };
    this.pinching = true;
    this.pointerDown = true;
    // Suppress click/tooltip while pinching (same as dragging)
    this.dragging = true;
    // Do not carry pointer movement from before the pinch into inertia
    this._pointerSamples = [];
  }

  private _endPinch() {
    this._pinchStart = null;
    this.pinching = false;
  }

  private _updatePinch() {
    const pinchStart = this._pinchStart;
    const points = this._pinchPoints();
    if (!pinchStart || !points || !this.ctx) return;

    const distance = this._pinchDistance(points[0], points[1]);
    if (distance === 0) return;

    const midpoint = {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2,
    };

    const newScale = this._constrainScale(pinchStart.scale * (distance / pinchStart.distance));
    this.setScale(newScale, this._instantMotion(this._scale));

    const translateMotion = this._instantMotion(this._translate);

    if (this.processTranslate) {
      // Translate is not in screen space (ex. globe rotation) - pan by the midpoint delta, same as dragging
      this.setTranslate(
        this._applyTranslate(
          pinchStart.translate.x,
          pinchStart.translate.y,
          midpoint.x - pinchStart.midpoint.x,
          midpoint.y - pinchStart.midpoint.y
        ),
        translateMotion
      );
    } else {
      // Keep the content under the initial midpoint anchored to the current midpoint, which
      // handles zooming and two-finger panning together
      const startMidpoint = this._domainPoint(pinchStart.midpoint);
      const currentMidpoint = this._domainPoint(midpoint);

      const invertTransformPoint = {
        x: (startMidpoint.x - this.ctx.padding.left - pinchStart.translate.x) / pinchStart.scale,
        y: (startMidpoint.y - this.ctx.padding.top - pinchStart.translate.y) / pinchStart.scale,
      };
      const newTranslate = {
        x: currentMidpoint.x - this.ctx.padding.left - invertTransformPoint.x * newScale,
        y: currentMidpoint.y - this.ctx.padding.top - invertTransformPoint.y * newScale,
      };

      // Constrain translate to active axis in domain mode
      if (this.mode === 'domain') {
        if (this.axis === 'x') newTranslate.y = 0;
        if (this.axis === 'y') newTranslate.x = 0;
      }

      this.setTranslate(newTranslate, translateMotion);
    }
  }

  onPointerDown(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (this.mode === 'none' || this.disablePointer) return;

    e.preventDefault();

    this._pointers.set(e.pointerId, localPoint(e));

    if (this.pinch && this._pointers.size >= 2) {
      // Additional pointer - transition from dragging (or a previous pinch) to a new pinch gesture
      this._startPinch();
      return;
    }

    this.pointerDown = true;
    this.dragging = false;
    this._suppressClick = false;
    this.startPoint = localPoint(e);
    this.startTranslate = this._translate.current;
    this.startRotation = this._rotation.current;
    this._pointerSamples = [];

    // Rotating only where there's a view to turn
    const drag = this._isKeyHeld(e, this.dragSwitchKey)
      ? this.drag === 'rotate'
        ? 'translate'
        : 'rotate'
      : this.drag;
    this._dragging = drag === 'rotate' && this.initialRotation ? 'rotate' : 'translate';

    this.ondragstart?.();
  }

  onPointerMove(e: PointerEvent & { currentTarget: HTMLElement }) {
    const endPoint = this._pointers.has(e.pointerId) ? localPoint(e) : null;
    if (endPoint) this._pointers.set(e.pointerId, endPoint);

    if (this.pinch && !this._pinchStart && this._pointers.size >= 2) {
      // Pointers started at the same location (zero distance) - anchor the pinch once they separate
      this._startPinch();
    }

    if (this._pinchStart) {
      e.preventDefault();
      e.stopPropagation(); // Stop tooltip from triggering (along with `capture: true`)
      // Keep receiving moves for both pointers, even if one leaves the element
      this._capturePointer(e);
      this._updatePinch();
      return;
    }

    if (!this.pointerDown || !endPoint) return;

    e.preventDefault(); // Stop text selection

    const deltaX = endPoint.x - this.startPoint.x;
    const deltaY = endPoint.y - this.startPoint.y;

    if (!this.dragging) {
      // If dragged beyond threshold, disable click propagation
      this.dragging = deltaX * deltaX + deltaY * deltaY > this.clickDistance;
    }

    if (this.dragging) {
      e.stopPropagation(); // Stop tooltip from triggering (along with `capture: true`)
      this._capturePointer(e);

      if (this._dragging === 'rotate') {
        const { x, y } = this.startRotation;
        const rotation = this._constrainRotation(
          this.processRotate
            ? this.processRotate(x, y, deltaX, deltaY)
            : { x: x + deltaX, y: y + deltaY }
        );
        this.setRotation(rotation, this._instantMotion(this._rotation));
        if (this.pivotRotate) {
          this.setTranslate(
            this.pivotRotate(
              this.startRotation,
              rotation,
              this.startTranslate,
              this._scale.current
            ),
            this._instantMotion(this._translate)
          );
        }
        return;
      }

      // Track pointer samples for inertia velocity calculation
      if (this.inertia.enabled) {
        const now = performance.now();
        this._pointerSamples.push({ x: endPoint.x, y: endPoint.y, t: now });
        // Trim to keep only samples within the velocity window (plus some buffer)
        const windowStart = now - this.inertia.velocityWindow * 2;
        while (this._pointerSamples.length > 2 && this._pointerSamples[0].t < windowStart) {
          this._pointerSamples.shift();
        }
      }

      this.setTranslate(
        this._applyTranslate(this.startTranslate.x, this.startTranslate.y, deltaX, deltaY),
        this._instantMotion(this._translate)
      );
    }
  }

  onPointerUp(e: PointerEvent & { currentTarget: HTMLElement }) {
    this._pointers.delete(e.pointerId);

    if (this._pinchStart) {
      if (this._pointers.size >= 2) {
        // Still enough pointers to pinch - re-anchor to the remaining pointers
        this._startPinch();
        return;
      }

      this._endPinch();

      const remaining = [...this._pointers.values()][0];
      if (remaining) {
        // Continue dragging with the remaining pointer without jumping
        this.startPoint = remaining;
        this.startTranslate = this._translate.current;
        this.startRotation = this._rotation.current;
        this._pointerSamples = [];
        return;
      }

      // Pinch ended without inertia (velocity samples are not tracked while pinching)
      this.pointerDown = false;
      this.dragging = false;
      this._suppressClick = true;
      this._dragEndedAt = performance.now();
      this.ondragend?.();
      return;
    }

    const wasDragging = this.dragging;
    this.pointerDown = false;
    this.dragging = false;
    if (wasDragging) {
      this._suppressClick = true;
      this._dragEndedAt = performance.now();
    }

    // Apply inertia if enabled and was dragging with enough velocity
    if (this.inertia.enabled && wasDragging && this._pointerSamples.length >= 2) {
      const now = performance.now();
      // Filter samples to the velocity measurement window
      const windowStart = now - this.inertia.velocityWindow;
      const recentSamples = this._pointerSamples.filter((s) => s.t >= windowStart);

      if (recentSamples.length >= 2) {
        // Compute velocity using recency-weighted per-segment approach.
        // More recent segments get higher weight, so the final gesture
        // direction/speed dominates over earlier movement in the window.
        let weightedVx = 0;
        let weightedVy = 0;
        let totalWeight = 0;

        for (let i = 1; i < recentSamples.length; i++) {
          const prev = recentSamples[i - 1];
          const curr = recentSamples[i];
          const segDt = curr.t - prev.t;
          if (segDt <= 0) continue;

          const segVx = (curr.x - prev.x) / segDt;
          const segVy = (curr.y - prev.y) / segDt;

          // Quadratic recency weight: recent segments contribute more
          const recency = (curr.t - windowStart) / this.inertia.velocityWindow;
          const weight = recency * recency;

          weightedVx += segVx * weight;
          weightedVy += segVy * weight;
          totalWeight += weight;
        }

        if (totalWeight > 0) {
          let vx = weightedVx / totalWeight;
          let vy = weightedVy / totalWeight;
          let speed = Math.sqrt(vx * vx + vy * vy);

          // Cap velocity to prevent wild throws
          if (speed > this.inertia.maxVelocity) {
            const ratio = this.inertia.maxVelocity / speed;
            vx *= ratio;
            vy *= ratio;
            speed = this.inertia.maxVelocity;
          }

          if (speed > this.inertia.minVelocity) {
            // Project target: velocity * decay multiplier (converts decay 0-1 to a distance factor)
            // With decay=0.99, factor = 100, giving a natural coast distance
            const factor = 1 / (1 - this.inertia.decay);
            const current = this._translate.current;
            const projectedX = current.x + vx * factor;
            const projectedY = current.y + vy * factor;

            // For tween motion, compute coast duration proportional to velocity.
            // Faster flings coast longer (similar to MapLibre/Google Maps behavior).
            const motionOptions =
              this._translate.type === 'tween'
                ? { duration: Math.min(speed * 500, 1200) }
                : undefined;

            this.setTranslate(
              this._applyTranslate(
                current.x,
                current.y,
                projectedX - current.x,
                projectedY - current.y
              ),
              motionOptions
            );
          }
        }
      }
      this._pointerSamples = [];
    }

    this.ondragend?.();
  }

  /**
   * Release a cancelled pointer (ex. touch interrupted by the browser).  Without this, stale
   * pointers would remain active and be treated as part of a subsequent pinch gesture.
   */
  onPointerCancel(e: PointerEvent & { currentTarget: HTMLElement }) {
    this._pointers.delete(e.pointerId);

    if (this._pinchStart) {
      if (this._pointers.size >= 2) {
        this._startPinch();
        return;
      }
      this._endPinch();
    }

    const remaining = [...this._pointers.values()][0];
    if (remaining) {
      // Continue dragging with the remaining pointer without jumping
      this.startPoint = remaining;
      this.startTranslate = this._translate.current;
      this.startRotation = this._rotation.current;
      this._pointerSamples = [];
      return;
    }

    if (!this.pointerDown) return;

    this.pointerDown = false;
    this.dragging = false;
    this._pointerSamples = [];
    this.ondragend?.();
  }

  /**
   * Keep the `click` that ends a drag from reaching what's under the pointer.  Registered in the
   * capture phase (top-down).  The browser fires `click` after `pointerup`, which already ended the
   * drag, so the drag is remembered until the next click or pointer down.  A keyboard `click`
   * (`detail: 0`) never ends a drag, so it always goes through.
   */
  onClickCapture(e: MouseEvent) {
    if ((this.dragging || this._suppressClick) && e.detail !== 0) {
      e.stopPropagation();
    }
    this._suppressClick = false;
  }

  onDoubleClick(e: MouseEvent & { currentTarget: HTMLElement }) {
    if (this.mode === 'none') return;
    // One of its presses dragged (both fall within the double click interval, about this long)
    if (performance.now() - this._dragEndedAt < 500) return;
    // Two quick clicks on something a click acts on (a link, a button, a form control) were meant
    // for it, not the chart.  Only within the chart: a chart inside a link still zooms.
    const target = e.target instanceof Element ? e.target.closest(INTERACTIVE) : null;
    if (target && target !== e.currentTarget && e.currentTarget.contains(target)) return;
    const point = localPoint(e);
    this.scaleTo(e.shiftKey ? 0.5 : 2, point);
  }

  private _isActivationKeyHeld(e: WheelEvent): boolean {
    if (!this.scrollActivationKey) return true;
    return this._isKeyHeld(e, this.scrollActivationKey);
  }

  private _isKeyHeld(e: MouseEvent, key: ScrollActivationKey): boolean {
    switch (key) {
      case 'meta':
        return e.metaKey;
      case 'alt':
        return e.altKey;
      case 'control':
        return e.ctrlKey;
      case 'shift':
        return e.shiftKey;
    }
  }

  onWheel(e: WheelEvent & { currentTarget: HTMLElement }) {
    if (this.mode === 'none' || this.scrollMode === 'none') return;

    // A trackpad pinch arrives as a wheel with the control key held.  It zooms the chart whatever
    // `scrollActivationKey` is, rather than leaving the browser to zoom the whole page.
    const pinchToZoom = e.ctrlKey;
    if (!pinchToZoom && !this._isActivationKeyHeld(e)) return;

    e.preventDefault();

    const point = (this.startPoint = localPoint(e));

    const instantMotionOptions = this._instantMotion(this._scale);

    if (this.scrollMode === 'scale' || pinchToZoom) {
      // Holding shift turns a wheel sideways (macOS for a mouse wheel, Firefox everywhere, Chrome
      // on Windows and Linux), so with `shift` as the activation key a scroll arrives mostly as
      // `deltaX`, and from a trackpad rarely only: a swipe is seldom dead straight.  Zoom by
      // whichever way it mostly scrolls, and don't also pan by the rest, or a zoom that's a little
      // off straight pans the domain far sideways.
      const shifted = this.scrollActivationKey === 'shift' && e.shiftKey;
      const deltaY = shifted && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const deltaX = shifted ? 0 : e.deltaX;

      // https://github.com/d3/d3-zoom#zoom_wheelDelta
      const scaleBy =
        -deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002) * (e.ctrlKey ? 10 : 1);

      this.scaleTo(Math.pow(2, scaleBy), point, instantMotionOptions);

      // In domain mode, also handle deltaX as pan (for trackpad horizontal scroll)
      if (this.mode === 'domain' && deltaX !== 0) {
        const startTranslate = this._translate.current;
        this.setTranslate(
          this._applyTranslate(startTranslate.x, startTranslate.y, -deltaX, 0),
          instantMotionOptions
        );
      }
    } else if (this.scrollMode === 'translate') {
      const startTranslate = this._translate.current;
      this._translate
        .set(
          this._applyTranslate(startTranslate.x, startTranslate.y, -e.deltaX, -e.deltaY),
          instantMotionOptions
        )
        .then(() => {})
        .catch(() => {});
    }

    // Scrolled mid-drag (ex. a trackpad or Magic Mouse touched while dragging): drag on from here,
    // as zoomed now, or the next move would apply the translate from before the zoom (far off)
    if (this.pointerDown && !this._pinchStart) {
      this.startTranslate = this._translate.current;
    }
  }
}

export function createDefaultTransformState() {
  return new TransformState(null, {
    mode: 'none',
    initialTranslate: DEFAULT_TRANSLATE,
    initialScale: DEFAULT_SCALE,
  });
}
