import { getContext, setContext, untrack } from 'svelte';
import {
  AmbientLight,
  Group,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Camera,
  type Intersection,
  type Object3D,
  type WebGLRenderer,
} from 'three';

import type { ClassStyle, ColorResolver, ResolvedColor } from '../utils/color.js';

/** How the view's camera sees the scene: what it looks at there, from which way, and how near */
export type SceneView = {
  target: Vector3;
  /** Degrees, as `perspective`'s (unused without a `view`) */
  rotate: number;
  tilt: number;
  /** How many times nearer than the view was fitted, as the transform's `scale` */
  scale: number;
};

/** Which end of an axis a side of the plot box is at */
export type Side = 'min' | 'max';

/**
 * Text drawn over the scene at a point in the chart's coordinates: `x` across the plot's width
 * and `y` down its height (as the chart's scales give them), and `z` up off the floor.
 */
export type SceneLabel = {
  key: string;
  x: number;
  y: number;
  z: number;
  text: string;
  class?: string;
  /** Hidden outside the plot box when the scene clips to it (unlike an axis's, beside it) */
  clip?: boolean;
  /** Pixels to move it across and down the screen */
  dx?: number;
  dy?: number;
  /** Which of its ends is at its point, across and down */
  textAnchor?: 'start' | 'middle' | 'end';
  verticalAnchor?: 'start' | 'middle' | 'end';
  /** Wrap onto more lines to keep within this many pixels */
  width?: number;
  /** Its font size (pixels, or a CSS size), in place of what `class` gives it */
  fontSize?: number | string;
  /** Inline CSS for its text (ex. its weight) */
  style?: string;
  /**
   * Where it is on the layer, in CSS pixels, in place of where its point projects to (ex. a label
   * laid along a line on screen)
   */
  screen?: { x: number; y: number };
  /** Lay its text along a path (SVG path data, from its `screen` spot), its middle at the path's */
  path?: string;
  /** Degrees to turn it about its anchor, clockwise on screen */
  rotate?: number;
  /** An image drawn in place of its text (ex. a map's icon), its size in pixels */
  image?: { href: string; width: number; height: number };
  /** The letters' CSS color, in place of what `class` gives them */
  color?: string;
  /** A halo around the letters, behind them (a CSS color), and its width in pixels */
  stroke?: string;
  strokeWidth?: number;
  /** How opaque its letters and its halo are (0 to 1), as SVG text's fill and stroke opacity */
  fillOpacity?: number;
  strokeOpacity?: number;
  /** How opaque it is as a whole (0 to 1), letters and halo together */
  opacity?: number;
  /**
   * The way it sits out from its point, in the chart's axes (ex. out from an axis): it's anchored
   * by its side nearest the point, whichever way the view turns that on screen, so it keeps the
   * same gap (in place of `textAnchor` / `verticalAnchor`)
   */
  outward?: { x: number; y: number; z: number };
  /** Pixels on screen between its point and its nearest side, along `outward` */
  gap?: number;
  /**
   * Grown with the chart's `canvas` zoom (and, through a `perspective` camera, with how near it
   * is), as text in an `Svg` or `Canvas` layer is, rather than kept the same size on screen
   */
  zooms?: boolean;
  /** Grown by this much about its point, offsets and all (ex. a map's names, smaller farther off) */
  scale?: number;
};

/**
 * A circle drawn over the scene at a point in the chart's coordinates (as `SceneLabel`), facing
 * the viewer: ex. a `Highlight`'s point.  Its props are an SVG `<circle>`'s, so classes style it.
 */
export type SceneMarker = {
  key: string;
  x: number;
  y: number;
  z: number;
  /** Radius in pixels on screen */
  r: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  class?: string;
  /**
   * Pointer handlers, as on the core marks' elements (ex. a `Highlight`'s `onPointClick`).  Only a
   * marker with one takes the pointer; the rest let it through to the scene beneath.
   */
  onclick?: (e: MouseEvent) => void;
  onpointerenter?: (e: PointerEvent) => void;
  onpointerleave?: (e: PointerEvent) => void;
};

/** Pointer handlers a mark takes, as the core marks' (called with the row under the pointer) */
export type MarkEvents = {
  onclick?: ((e: MouseEvent, detail: { data: any }) => void) | null;
  ondblclick?: ((e: MouseEvent, detail: { data: any }) => void) | null;
  onpointerenter?: ((e: PointerEvent, detail: { data: any }) => void) | null;
  onpointerover?: ((e: PointerEvent, detail: { data: any }) => void) | null;
  onpointermove?: ((e: PointerEvent, detail: { data: any }) => void) | null;
  onpointerleave?: ((e: PointerEvent, detail: { data: any }) => void) | null;
  onpointerout?: ((e: PointerEvent, detail: { data: any }) => void) | null;
};

/**
 * A mark's own handlers, as `events` calls them: with the row under the pointer, or none for a
 * mark at pixels, picked by the `pixelRow` standing in for one
 */
export function rowEvents(handlers: MarkEvents, pixelRow: unknown): MarkEvents {
  return Object.fromEntries(
    Object.entries(handlers).map(([name, handler]) => [
      name,
      handler &&
        ((e: any, { data }: { data: any }) =>
          handler(e, { data: data === pixelRow ? undefined : data })),
    ])
  );
}

/** Whether any of `events` is set */
export function hasEvents(events: MarkEvents | undefined) {
  return !!events && Object.values(events).some((handler) => typeof handler === 'function');
}

/** A mark's object the pointer can hit, and the data row each hit is on */
export type Pickable = {
  object: Object3D;
  datum: (hit: Intersection) => unknown;
  /** Whether hovering it shows the tooltip (else it's picked only for `events`) @default true */
  tooltip?: () => boolean;
  /** Its pointer handlers, called with the row under the pointer */
  events?: () => MarkEvents | undefined;
};

const KEY = Symbol('LayerChart3DScene');

/**
 * What a `WebGL` shares with the marks inside it.  Marks lay out in the chart's pixel
 * coordinates, as they would on a flat chart, and add their objects to `root`, which stands the
 * plot box up in the scene: chart `x` runs along three.js `x`, chart `y` along `z` (towards the
 * viewer), and height along `y` (up).
 */
/**
 * Height between marks' groups in the flat mode: above any mark's own lift off the floor (ex. a
 * `Rule`'s half pixel), so the order marks are declared decides which covers which
 */
const LAYER_STEP = 2;

export class SceneState {
  /** The group every mark adds to, its origin at the plot's `(0, 0)` corner on the floor */
  readonly root = new Group();

  /** Ask for a frame (the scene only renders on demand) */
  invalidate: () => void = () => {};

  /**
   * Move the view of a chart that isn't a globe (ex. following a route) by setting the chart's `canvas` transform
   * to match, at once: so a drag, zoom or reset carries on from there
   */
  lookAt: (view: SceneView) => void = () => {};

  /** Each mark's own group, in the order they're declared */
  readonly #layers: Group[] = [];
  /**
   * Where each layer is declared, for a mark set up after the others (ex. inside an `{#if}` that
   * turned on) to stack where it's declared rather than on top.  Each layer reads `#orderVersion`
   * in an effect, which Svelte runs in declaration order, so bumping it renumbers them all.
   */
  #orderVersion = $state(0);
  #orderPass = -1;
  #nextOrder = 0;
  #settled = false;
  #reorderRequested = false;
  /** Whether marks stack in the order they're declared (the flat mode) */
  #stacked = false;

  /**
   * A group for a mark's objects, in the scene from now until the mark goes.  Call during the
   * mark's setup.  In the flat mode, each group stands `LAYER_STEP` above the one set up before
   * it, so marks cover each other in the order they're declared (as in an `Svg` or `Canvas`
   * layer) rather than by their small lifts off the floor; in a 3D view they're all at the floor.
   */
  layer() {
    const group = new Group();
    group.userData.layer = true;
    // Past the plot box's sides where asked (ex. a line's markers at its edge, as SVG's overflow)
    if (isUnclipped()) group.userData.unclipped = true;
    this.#layers.push(group);
    $effect.pre(() => {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      this.#orderVersion;
      group.userData.order = untrack(() => this.#position());
    });
    if (this.#settled) this.#reorder();
    else queueMicrotask(() => (this.#settled = true));
    // Inside a `Group`, under its own (moved by it, as an SVG `<g>` moves what's in it)
    const parent = getParent()?.object ?? this.root;
    parent.add(group);
    this.#place();
    $effect(() => () => {
      this.#layers.splice(this.#layers.indexOf(group), 1);
      parent.remove(group);
      this.#place();
    });
    return group;
  }

  /** The next layer's position in this pass (see `#orderVersion`) */
  #position() {
    if (this.#orderPass !== this.#orderVersion) {
      this.#orderPass = this.#orderVersion;
      this.#nextOrder = 0;
    }
    return this.#nextOrder++;
  }

  /** Renumber the layers (once, after this tick's marks set up), and stack them in that order */
  #reorder() {
    if (this.#reorderRequested) return;
    this.#reorderRequested = true;
    queueMicrotask(() => {
      this.#reorderRequested = false;
      this.#orderVersion++;
      // Once the layers' effects have renumbered them
      queueMicrotask(() => {
        this.#layers.sort((a, b) => a.userData.order - b.userData.order);
        this.#place();
      });
    });
  }

  /** Stack the marks' groups in the order they're declared (the flat mode), or not */
  stack(stacked: boolean) {
    if (stacked === this.#stacked) return;
    this.#stacked = stacked;
    this.#place();
  }

  #place() {
    this.#layers.forEach((group, i) => group.position.setY(this.#stacked ? i * LAYER_STEP : 0));
    this.stackHeight = this.#stacked ? this.#layers.length * LAYER_STEP : 0;
    this.invalidate();
  }

  /**
   * How high the flat mode's stacked layers reach, for the camera to look down from above them
   * all (ex. a `Calendar`'s `Rect` per day is hundreds of layers)
   */
  stackHeight = $state(0);

  colors: ColorResolver | null = null;
  camera: Camera | null = null;

  /** Bumped when the theme changes, so marks re-resolve their CSS colors */
  themeVersion = $state(0);

  /** Bumped whenever the camera moves, so labels re-project */
  cameraVersion = $state(0);

  /**
   * The chart's `canvas` zoom, and how far the camera is from what it looks at, as last placed
   * (read after `cameraVersion`, which bumps as they change)
   */
  zoom = 1;
  targetDistance = 0;
  /** What the camera looks at in the scene, as last placed */
  readonly target = new Vector3();
  /** Cameras where the view's about to be, for what loads as it's seen (see `Camera`'s `ahead`) */
  ahead = $state.raw<Camera[]>([]);
  /** Cameras midway on a flight, and where it lands: seen there at rest, rather than in passing */
  landing = $state.raw<Camera[]>([]);
  /**
   * Flat, the chart's `canvas` pan: a point `p` from the plot's corner lands at `pan + zoom * p`
   * (read after `cameraVersion`)
   */
  pan = { x: 0, y: 0 };

  /** The sides of the plot box away from the camera, for walls and axes to stand on */
  far = $state<{ x: Side; y: Side }>({ x: 'max', y: 'min' });

  /** The layer's size in CSS pixels */
  width = $state(0);
  height = $state(0);

  /** How many `Light`s the scene has; it lights itself until it has one */
  lights = $state(0);

  /** How many of them cast shadows */
  shadows = $state(0);

  /** Whether the camera has been fitted to the chart, so a frame shows it where it belongs */
  fitted = $state(false);

  /** Whether marks are clipped to the plot box (see `WebGL`'s `clip`) */
  clip = $state(false);

  /** The plot box's size, in the chart's pixels */
  plot = $state({ width: 0, height: 0 });

  /**
   * The chart pixels one pixel on screen spans at the camera's target as fitted (before any
   * zoom), to size things drawn in the scene to read at a size on screen (ex. an axis' labels)
   */
  unit = $state(1);

  /** Whether a point of the plot (`x` across, `y` down) is clipped away */
  clipped(x: number, y: number) {
    return (
      this.clip && (x < -0.5 || x > this.plot.width + 0.5 || y < -0.5 || y > this.plot.height + 0.5)
    );
  }

  // (Closing over what they read, rather than reading a mark's state: see `addLabels`)
  #grounds = $state.raw<((x: number, y: number) => number | null)[]>([]);

  /**
   * Say how high the ground is (in the chart's `z`) at a spot of a flat chart (`x` across, `y`
   * down), `null` where unknown, until the returned cleanup runs (ex. a `GeoTile`'s terrain): the
   * camera's kept above it.  Call from an effect reading what `height` does, so a new one replaces
   * the old
   */
  addGround(height: (x: number, y: number) => number | null) {
    // Asked no more from its cleanup on (its mark's state is gone), though still listed until after
    let live = true;
    const ground = (x: number, y: number) => (live ? height(x, y) : null);
    const remove = this.#add(
      ground,
      () => this.#grounds,
      (grounds) => (this.#grounds = grounds)
    );
    return () => {
      live = false;
      remove();
    };
  }

  /**
   * Marks laid onto the ground rather than drawn in the scene (ex. a line without heights of its
   * own, over terrain): drawn into the ground's own images instead, so the ground never hides
   * them however coarse it's drawn.  Its children are where they were in the scene's `root`.  Lit
   * evenly to their own colors (a Lambert surface reflects `1 / π` of the light on it), as the
   * ground's lighting doesn't shade them.
   */
  readonly draped = new Scene().add(new AmbientLight(0xffffff, Math.PI));
  /** How many grounds take marks laid onto them (see `drapeOnto`) */
  drapeTargets = $state(0);

  /**
   * Say there's ground to lay marks onto (ex. a `GeoTile`'s terrain), drawing `draped` into it
   * just before each frame (as `render`), until the returned cleanup runs
   */
  drapeOnto(render: (renderer: WebGLRenderer) => void) {
    untrack(() => this.drapeTargets++);
    const remove = this.onBeforeRender(render);
    return () => {
      remove();
      queueMicrotask(() => this.drapeTargets--);
    };
  }

  /**
   * Lay a mark's `layer` onto the ground while there's ground for it and `when` holds: call
   * during the mark's setup
   */
  drape(layer: Group, when: () => boolean) {
    $effect(() => {
      if (!when() || !this.drapeTargets) return;
      const parent = layer.parent;
      if (!parent) return;
      this.draped.add(layer);
      this.invalidate();
      return () => {
        // Back where it was, unless its mark's gone
        if (layer.parent === this.draped && this.#layers.includes(layer)) parent.add(layer);
        else this.draped.remove(layer);
        this.invalidate();
      };
    });
  }

  #beforeRender = new Set<(renderer: WebGLRenderer) => void>();

  /** Call `render` just before each frame is drawn, until the returned cleanup runs */
  onBeforeRender(render: (renderer: WebGLRenderer) => void) {
    this.#beforeRender.add(render);
    return () => {
      this.#beforeRender.delete(render);
    };
  }

  /** Called by the layer just before each frame is drawn */
  beforeRender(renderer: WebGLRenderer) {
    for (const render of this.#beforeRender) render(renderer);
  }

  /**
   * How high a mark without heights of its own stands at a spot of the chart (`x` across, `y`
   * down) in a 3D view: on the ground (ex. a `GeoTile`'s terrain), else at `0`.  Read in a
   * derived, it follows the ground as sharper tiles load.
   */
  standAt(x: number, y: number) {
    return this.groundAt(x, y) ?? 0;
  }

  /** Whether any ground's been said (marks only look for it then) */
  get hasGround() {
    return this.#grounds.length > 0;
  }

  #floors = $state.raw<object[]>([]);

  /**
   * Say a mark covers the floor and takes shadows itself (ex. a map's tiles beneath its buildings),
   * until the returned cleanup runs: a `Light` then draws none on the floor, which would double them
   * wherever the two, at the same height, happened to show through each other
   */
  coverFloor() {
    return this.#add<object>(
      {},
      () => this.#floors,
      (floors) => (this.#floors = floors)
    );
  }

  /** Whether a mark covers the floor (see `coverFloor`) */
  get floorCovered() {
    return this.#floors.length > 0;
  }

  /** The ground's height at a spot of the chart: the highest said there, else `null` */
  groundAt(x: number, y: number) {
    let top: number | null = null;
    for (const height of this.#grounds) {
      const h = height(x, y);
      if (h != null && Number.isFinite(h) && (top == null || h > top)) top = h;
    }
    return top;
  }

  #labels = $state.raw<{ readonly current: SceneLabel[] }[]>([]);
  #markers = $state.raw<SceneMarker[][]>([]);
  readonly pickables = new Set<Pickable>();
  #vector = new Vector3();

  #labelSets = $derived(this.#labels.map((set) => set.current));

  get labelSets() {
    return this.#labelSets;
  }

  /**
   * Draw `labels` over the scene until the returned cleanup runs.  Call from an effect, so new
   * labels replace the old; or once with a function reading them, for those changing as the view
   * does: all marks' are then drawn at once, rather than the list made again as each mark's change.
   */
  addLabels(labels: SceneLabel[] | (() => SceneLabel[])) {
    // Read by an effect of the mark's own, and kept here: were the scene to read the mark's state
    // itself, it'd still depend on it (and check it) once the mark is gone
    let current = $state.raw(typeof labels === 'function' ? untrack(labels) : labels);
    if (typeof labels === 'function') $effect(() => void (current = labels()));
    const set = {
      get current() {
        return current;
      },
    };
    return this.#add(
      set,
      () => this.#labels,
      (sets) => (this.#labels = sets)
    );
  }

  get markerSets() {
    return this.#markers;
  }

  /** Draw `markers` over the scene until the returned cleanup runs (as `addLabels`) */
  addMarkers(markers: SceneMarker[]) {
    return this.#add(
      markers,
      () => this.#markers,
      (sets) => (this.#markers = sets)
    );
  }

  /** A set whose cleanup just ran: its place kept for the set its effect adds next, in its stead */
  #vacated: unknown = null;

  /**
   * Add a mark's set (of labels or markers) to `sets` until the returned cleanup runs: in the place
   * of the set it replaces, as its effect runs again (so the sets keep their order, and those
   * drawn aren't all made anew as each changes), else last
   */
  #add<T>(set: T, sets: () => T[], write: (sets: T[]) => void) {
    // Called from marks' effects, which mustn't come to depend on the list they add to
    untrack(() => {
      const current = sets();
      const at = this.#vacated ? current.indexOf(this.#vacated as T) : -1;
      this.#vacated = null;
      if (at < 0) write([...current, set]);
      else write(current.map((s, i) => (i === at ? set : s)));
    });
    return () => {
      // (An effect's cleanup runs just before it does again)
      this.#vacated = set;
      // Gone, if not replaced.  Not written in the teardown itself: Svelte (5.56) can lose a write
      // made while an effect tears down, leaving the new set that replaces this one undrawn
      queueMicrotask(() => {
        if (this.#vacated === set) this.#vacated = null;
        const current = untrack(sets);
        if (current.includes(set)) write(current.filter((s) => s !== set));
      });
    };
  }

  /** Let the pointer pick `pickable` (for tooltips) until the returned cleanup runs */
  addPickable(pickable: Pickable) {
    this.pickables.add(pickable);
    return () => {
      this.pickables.delete(pickable);
    };
  }

  /** A CSS color as three.js draws it, re-resolved when the theme changes */
  color(value: string): ResolvedColor | null {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.themeVersion;
    return this.colors?.resolve(value) ?? null;
  }

  /**
   * What a mark's CSS `class` sets (its fill, stroke, and opacity, as the core `Canvas` layer
   * reads them), re-read when the theme changes.  `null` without one, or before the layer mounts.
   */
  style(
    classes: string | null | undefined,
    /** Attributes LayerChart's styles read (ex. a label's `data-placement`) */
    attributes?: Record<string, string>
  ): ClassStyle | null {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.themeVersion;
    return classes || attributes ? (this.colors?.style(classes ?? '', attributes) ?? null) : null;
  }

  /**
   * The font size (pixels) and weight text has here: its `class`'s (ex. `text-xs font-semibold`),
   * else the chart's, as an SVG or Canvas label inherits them.  `null` before the layer mounts.
   */
  font(classes: string | null | undefined): { size: number; weight: string } | null {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.themeVersion;
    const style = this.colors?.style(classes ?? '');
    return style && style.fontSize > 0 ? { size: style.fontSize, weight: style.fontWeight } : null;
  }

  /** A point in the scene (ex. where the pointer hit a mark) in chart coordinates */
  toChart(point: Vector3): { x: number; y: number; z: number } {
    return {
      x: point.x - this.root.position.x,
      y: point.z - this.root.position.z,
      z: point.y - this.root.position.y,
    };
  }

  /**
   * How far to shift a label with `outward` back over its point, as percents of its width and
   * height: by its side nearest the point, sliding round as the view turns
   */
  outwardShift(label: SceneLabel): { x: number; y: number; dx: number; dy: number } | null {
    const outward = label.outward;
    if (!outward) return null;
    const from = this.project(label.x, label.y, label.z);
    const to = this.project(label.x + outward.x, label.y + outward.y, label.z + outward.z);
    if (!from || !to) return null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (!length) return { x: -50, y: -50, dx: 0, dy: 0 };
    // Pointing right, its left side is at the point (0%); left, its right (-100%); between, between
    const along = (d: number) => -50 + 50 * Math.max(-1, Math.min(1, (d / length) * 1.4));
    const gap = label.gap ?? 0;
    return { x: along(dx), y: along(dy), dx: (dx / length) * gap, dy: (dy / length) * gap };
  }

  /**
   * How much larger than as given a label at a point in chart coordinates reads with the chart's
   * `canvas` zoom, as text in an `Svg` or `Canvas` layer grows with it: by the zoom, and through a
   * `perspective` camera, larger nearer it and smaller farther than what it looks at
   */
  labelScale(x: number, y: number, z: number): number {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.cameraVersion;
    const camera = this.camera;
    if (!(camera instanceof PerspectiveCamera) || !(this.targetDistance > 0)) return this.zoom;
    const depth = -this.#vector
      .set(x, z, y)
      .add(this.root.position)
      .applyMatrix4(camera.matrixWorldInverse).z;
    return depth > 0 ? (this.zoom * this.targetDistance) / depth : this.zoom;
  }

  /**
   * How large a map's name reads at a point in chart coordinates through a tilted camera: half as it'd grow with nearness, so those far off shrink less than the
   * ground does (and `1` without a `perspective` camera)
   */
  perspectiveRatio(x: number, y: number, z: number): number {
    return 0.5 + (0.5 * this.labelScale(x, y, z)) / (this.zoom || 1);
  }

  /** Where a point in chart coordinates lands on the layer, in CSS pixels; `null` behind the camera */
  /**
   * `clipped` and `project` for many points at once (ex. each frame's labels): the scene read once,
   * so as reactive as calling them, without reading it again for each point
   */
  projector() {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.cameraVersion;
    const camera = this.camera;
    const { width, height, clip } = this;
    const { width: plotWidth, height: plotHeight } = this.plot;
    const offset = this.root.position.clone();
    const v = new Vector3();
    return {
      clipped: (x: number, y: number) =>
        clip && (x < -0.5 || x > plotWidth + 0.5 || y < -0.5 || y > plotHeight + 0.5),
      project: (x: number, y: number, z: number): { x: number; y: number } | null => {
        if (!camera || !width || !height) return null;
        v.set(x, z, y).add(offset).project(camera);
        if (v.z > 1) return null;
        return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
      },
    };
  }

  project(x: number, y: number, z: number): { x: number; y: number } | null {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.cameraVersion;
    const camera = this.camera;
    if (!camera || !this.width || !this.height) return null;
    const v = this.#vector.set(x, z, y).add(this.root.position).project(camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }
}

const PARENT = Symbol('LayerChartWebGLParent');

/**
 * A `Group`'s object, which the marks inside add theirs to, and where it is on the plot (its
 * pixels across and down, with every `Group` it's in): for what's placed outside the scene
 * (labels over it) to move with it
 */
export type SceneParent = {
  object: Object3D;
  readonly x: number;
  readonly y: number;
  /** How opaque what's inside is drawn, its `Group`s' opacities multiplied (ex. `opacity={0.2}`) */
  readonly opacity?: number;
};

/** The opacity the `Group`s a mark is in draw it at (1 outside any) */
export function groupOpacity(): () => number {
  const parent = getParent();
  return () => parent?.opacity ?? 1;
}

/** Put the marks inside under `parent` (see `SceneParent`) */
export function setParent(parent: SceneParent) {
  setContext(PARENT, parent);
}

/** The `Group` marks here are in, if any (see `SceneParent`) */
export function getParent(): SceneParent | undefined {
  return getContext<SceneParent | undefined>(PARENT);
}

const UNCLIPPED = Symbol('LayerChartWebGLUnclipped');

/** Keep what marks inside draw from being clipped to the plot box (ex. an axis' labels beside it) */
export function setUnclipped() {
  setContext(UNCLIPPED, true);
}

/** Whether marks here are kept from being clipped to the plot box (see `setUnclipped`) */
export function isUnclipped() {
  return getContext<boolean>(UNCLIPPED) ?? false;
}

/** The scene marks inside draw in, or `undefined` for none (they're then drawn as another layer's) */
export function setSceneContext<T extends SceneState | undefined>(state: T): T {
  return setContext(KEY, state);
}

/** Whether this is inside a `<WebGL>` scene (a layer-agnostic mark draws its WebGL version there) */
export function hasSceneContext(): boolean {
  return getContext<SceneState | undefined>(KEY) !== undefined;
}

export function getSceneContext(): SceneState {
  const state = getContext<SceneState | undefined>(KEY);
  if (!state) {
    throw new Error('LayerChart 3D: marks from `@layerchart/webgl` must be inside a `<WebGL>`');
  }
  return state;
}
