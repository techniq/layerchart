import { untrack } from 'svelte';
import {
  Box3,
  Frustum,
  MathUtils,
  Matrix4,
  PerspectiveCamera,
  Vector3,
  type Camera,
  type OrthographicCamera,
} from 'three';

import { cameraPanZoom, type PanZoom } from '../../../utils/camera.js';
import {
  ancestor,
  tileCover,
  tileLatitude,
  tileLongitude,
  type Tile,
} from '../../../utils/tiles.js';
import type { TileMap } from './TileMap.svelte.js';

type TilePickerOptions = {
  readonly tileSize: number;
  readonly zoomDelta: number;
  /** How deep the tiles go */
  readonly deepest: number;
  /** Cameras to pick tiles for beforehand, too */
  readonly ahead: Camera[];
  /** Cameras a flight comes to rest at (or nearly), whose tiles are wanted however fast it goes */
  readonly landing: Camera[];
  /** Whether the tiles are raised into terrain, which the camera is kept above */
  readonly terrain: boolean;
  /** The lowest and highest a tile's terrain reaches (in meters), once that's known */
  rangeOf(tile: Tile): [number, number] | null;
};

/** How much larger than the size it splits at a tile looks before it is, and smaller before it's joined */
const hysteresis = 1.25;

/**
 * Seconds a tile's parts should stay in view (at the camera's speed, at the least) to be worth
 * splitting it into: moving fast (ex. following a route), parts the camera's past in a moment
 * would only be loaded and let go, holding up those it's coming to.  Stopped, it sees them all.
 */
const shortestStay = 0.5;

/**
 * How many tiles a camera's view is split into, at most: about twice as many as a 1920 × 1080 view
 * tilted low over terrain wants.  Past it, those looking smallest are left coarser.
 */
const mostTiles = 512;

/** Picks the tiles to draw: those covering the chart, or in a 3D view, those its camera sees */
export class TilePicker {
  readonly #map: TileMap;
  readonly #options: TilePickerOptions;

  /**
   * Bumped as the camera moves, at most every 100ms and once more as it stops: picking tiles
   * every frame of a drag only to load and drop them as it passes costs more than it shows
   */
  #looked = $state(0);

  /**
   * The tiles picked last (and the tiles split to reach them), so a tile near the size it splits
   * at keeps its zoom as the camera moves to and fro: split once it looks `hysteresis` times
   * larger, joined again once its parts look `hysteresis` times smaller
   */
  #last = { leaves: new Set<string>(), split: new Set<string>() };
  /** Where the camera was when the tiles were last picked, and when: how fast it's moving */
  #lastPick: { position: Vector3; time: number } | null = null;
  /** The camera's speed as the tiles were last picked, for those ahead too */
  #speed = 0;
  /** Picked moving, they're picked again a moment on, so stopped, it sees them all */
  #settling: ReturnType<typeof setTimeout> | undefined;
  /** The camera's moved since the tiles were last picked */
  #moved = false;

  constructor(map: TileMap, options: TilePickerOptions) {
    this.#map = map;
    this.#options = options;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    $effect(() => {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      map.scene.cameraVersion;
      const now = performance.now();
      clearTimeout(timer);
      this.#moved = true;
      if (now - last > 100) {
        last = now;
        untrack(() => this.#looked++);
      }
      timer = setTimeout(() => {
        last = performance.now();
        this.#moved = false;
        this.#looked++;
      }, 100);
    });
    $effect(() => () => {
      clearTimeout(timer);
      clearTimeout(this.#settling);
    });
  }

  /** Whether they're about to be picked again, the camera having just moved */
  get busy() {
    return this.#moved || this.#settling !== undefined;
  }

  /** The tiles to draw: those the camera sees in a 3D view, else those covering the chart */
  readonly tiles = $derived.by((): Tile[] => this.#seen ?? this.#cover);

  /**
   * Coarse tiles beneath those drawn, so one still loading never leaves a hole: `#roots`, or
   * in a 3D view of a flat Web Mercator map (reaching as far as the camera sees), those a couple
   * of zooms coarser than the coarsest in view, under all of them (no more than 32)
   */
  readonly backdrop = $derived.by((): Tile[] => {
    const seen = this.#seen;
    if (!seen?.length || !this.#map.wholeTiles) return this.#roots;
    let zoom = Math.max(0, Math.min(...seen.map((tile) => tile[2])) - 2);
    for (;;) {
      const under = new Map<string, Tile>();
      for (const tile of seen) {
        const { tile: parent } = ancestor(tile, zoom);
        under.set(parent.join('/'), parent);
      }
      if (under.size <= 32 || zoom === 0) return [...under.values()];
      zoom--;
    }
  });

  /**
   * The tiles the cameras `ahead` (or `landing`) see that the view's camera doesn't (yet), as the view's camera
   * moves
   */
  readonly ahead = $derived.by((): Tile[] => {
    const { ahead, landing } = this.#options;
    const cameras = [...landing, ...ahead];
    const { ctx } = this.#map;
    if (!cameras.length || (ctx.view && !this.#seen)) return [];
    const inView = new Set(this.tiles.map((tile) => tile.join('/')));
    const found = new Map<string, Tile>();
    for (const camera of cameras) {
      const seen = ctx.view
        ? this.#seenBy(camera, false, landing.includes(camera) ? 0 : this.#speed)
        : this.#coveredBy(cameraPanZoom(camera as OrthographicCamera, ctx.padding));
      for (const tile of seen) {
        const key = tile.join('/');
        if (!inView.has(key)) found.set(key, tile);
      }
    }
    return [...found.values()];
  });

  /**
   * The style's zoom, for its names and areas stood up: as its 512 pixel tiles', at the middle of
   * the view (flat, zoomed by the chart's `canvas` zoom; in a 3D view, as near or far as the
   * camera sees the ground there)
   */
  readonly styleZoom = $derived.by(() => {
    const { ctx, scene, sphere } = this.#map;
    const projection = ctx.geo.projection;
    if (!projection) return 0;
    const flat = Math.log2((projection.scale() * 2 * Math.PI) / 512);
    if (!ctx.view) {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      this.#looked;
      return flat + Math.log2(scene.zoom || 1);
    }
    const camera = scene.camera;
    if (!camera || !scene.fitted) return flat;
    // Follows the camera as it moves, a few times a second (as the tiles do)
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.#looked;
    // Screen pixels a scene pixel spans there (as `#seenBy` measures tiles)
    const area = untrack(() => ctx.box.height) || scene.height;
    if (!(camera instanceof PerspectiveCamera)) {
      const ortho = camera as OrthographicCamera;
      return flat + Math.log2((area * ortho.zoom) / (ortho.top - ortho.bottom));
    }
    const focal = area / 2 / Math.tan(MathUtils.degToRad(camera.fov) / 2);
    const origin = scene.root.position;
    let distance: number;
    if (sphere) {
      const center = new Vector3(...sphere.center).add(origin);
      distance = camera.position.distanceTo(center) - sphere.radius;
    } else {
      // Along the line of sight to the ground
      const direction = camera.getWorldDirection(new Vector3());
      distance = (origin.y - camera.position.y) / direction.y;
      if (!(distance > 0)) distance = camera.position.distanceTo(origin);
    }
    return flat + Math.log2(focal / Math.max(distance, 1e-6));
  });

  /**
   * The tiles covering the chart (padding included), as the core `GeoTile` picks them: flat, for
   * what the chart's `canvas` pan and zoom show (a few times a second, see `#looked`), so zooming
   * out shows more of the map and zooming in sharper tiles
   */
  readonly #cover = $derived.by((): Tile[] => {
    const { ctx, scene } = this.#map;
    if (ctx.view) return this.#coveredBy({ scale: 1, x: 0, y: 0 });
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.#looked;
    return this.#coveredBy({ scale: scene.zoom, ...scene.pan });
  });

  /** The tiles covering the chart, panned and zoomed */
  #coveredBy({ scale: k, x, y }: PanZoom): Tile[] {
    const { ctx } = this.#map;
    const projection = ctx.geo.projection;
    if (!projection) return [];
    const center = projection([0, 0]) ?? [0, 0];
    return tileCover({
      scale: projection.scale() * k,
      center: [x + k * center[0] + ctx.padding.left, y + k * center[1] + ctx.padding.top],
      width: ctx.containerWidth,
      height: ctx.containerHeight,
      tileSize: this.#options.tileSize,
      zoomDelta: this.#options.zoomDelta,
      turn: this.#map.turn,
    });
  }

  /**
   * Coarse tiles under the map: the chart's own cover three zooms up (in a 3D view, with their
   * neighbors, as the camera can look past the map's edge); on a globe, the whole world.  A 3D
   * view picks its tiles starting from these, and they're drawn beneath the tiles wanted as a
   * backdrop, so a tile still loading never leaves a hole
   */
  readonly #roots = $derived.by((): Tile[] => {
    const { ctx, sphere } = this.#map;
    const roots = new Map<string, Tile>();
    if (sphere) {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) roots.set(`${x}/${y}`, [x, y, 2]);
      return [...roots.values()];
    }
    const z0 = Math.max(0, (this.#cover[0]?.[2] ?? 0) - 3);
    const spread = ctx.view ? 1 : 0;
    for (const [x, y, z] of this.#cover) {
      const n = 1 << (z - z0);
      for (let dy = -spread; dy <= spread; dy++) {
        for (let dx = -spread; dx <= spread; dx++) {
          const tile: Tile = [Math.floor(x / n) + dx, Math.floor(y / n) + dy, z0];
          if (this.#map.onMap(tile)) roots.set(tile.join('/'), tile);
        }
      }
    }
    return [...roots.values()];
  });

  /**
   * In a 3D view, the tiles the camera sees, each as deep as it needs to be to look about
   * `tileSize` pixels across on screen (with `zoomDelta`, sharper or coarser): sharp up close and
   * coarse in the distance, refined as the camera moves in.  Starting from coarse tiles around
   * the map, each splits in four while it looks larger than that, and is left out off screen.
   */
  readonly #seen = $derived.by((): Tile[] | null => {
    const { ctx, scene } = this.#map;
    const camera = scene.camera;
    if (!ctx.view || !ctx.geo.projection || !camera || !scene.fitted) return null;
    // Follows the camera as it moves, a few times a second (see `#looked`)
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    this.#looked;
    // Scene units a second the camera's moving: none once it's stopped (the pick after it has)
    const now = performance.now();
    const speed = this.#lastPick
      ? camera.position.distanceTo(this.#lastPick.position) /
        Math.max(0.05, (now - this.#lastPick.time) / 1000)
      : 0;
    this.#lastPick = { position: camera.position.clone(), time: now };
    this.#speed = speed;
    clearTimeout(this.#settling);
    this.#settling = undefined;
    if (speed > 1e-3)
      this.#settling = setTimeout(() => {
        this.#settling = undefined;
        this.#looked++;
      }, 250);
    const result = this.#seenBy(camera, true, speed);

    const split = new Set<string>();
    for (let [x, y, z] of result) {
      while (z > 0) {
        x >>= 1;
        y >>= 1;
        z--;
        const key = `${x}/${y}/${z}`;
        if (split.has(key)) break;
        split.add(key);
      }
    }
    this.#last = { leaves: new Set(result.map((tile) => tile.join('/'))), split };
    return result;
  });

  /**
   * The tiles `camera` sees, each as deep as it needs to be (see `#seen`) - though no smaller
   * than it passes in a moment going at `speed` (see `shortestStay`) - those near the size they
   * split at kept at the zoom picked last if `sticky`.  Those looking largest are split first, so
   * running out of tiles (`mostTiles`) leaves all of them a little coarser, rather than some of
   * them (ex. right in front of the camera) not split at all.
   */
  #seenBy(camera: Camera, sticky: boolean, speed = 0): Tile[] {
    const { ctx, scene, sphere, wholeTiles, turn } = this.#map;
    const { tileSize, zoomDelta, deepest, terrain } = this.#options;
    const { leaves, split } = this.#last;
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    const origin = scene.root.position;
    const place = this.#map.placer();
    const globeCenter = sphere ? new Vector3(...sphere.center).add(origin) : null;
    // On a globe, a tile is curved: its corners alone don't bound it, and it faces away from the
    // camera on the far side.  Up close only a small cap of it is above the horizon, so a coarse
    // tile is sampled finely enough that some of its points land in that cap
    const horizon =
      sphere && globeCenter
        ? Math.acos(Math.min(1, sphere.radius / camera.position.distanceTo(globeCenter)))
        : 0;
    const grids = new Map<number, number[][]>();
    const samplesAt = (z: number) => {
      if (!sphere) {
        return [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ];
      }
      let grid = grids.get(z);
      if (!grid) {
        // A sample at least every half the horizon's reach across the tile, 3 × 3 at the least
        const across = (2 * Math.PI) / 2 ** z;
        const n = Math.min(32, Math.max(2, Math.ceil(across / Math.max(horizon / 2, 1e-3))));
        const steps = Array.from({ length: n + 1 }, (_, k) => k / n);
        grid = steps.flatMap((v) => steps.map((u) => [u, v]));
        grids.set(z, grid);
      }
      return grid;
    };
    const facing = new Vector3();
    const toCamera = new Vector3();
    // The tallest terrain, read without following it: tiles loading widen the `z` domain, and
    // picking tiles again for it would load more, without end
    const lift = untrack(() => Number(ctx.zScale(ctx.zDomain?.[1] ?? 0)) || 0);
    const target = tileSize / 2 ** zoomDelta;
    // Screen pixels a scene pixel spans a unit away (perspective), or anywhere (orthographic): the
    // camera frames the plot area, `ctx.box.height` pixels tall
    const area = untrack(() => ctx.box.height) || scene.height;
    const perspective = camera instanceof PerspectiveCamera;
    const focal = perspective ? area / 2 / Math.tan(MathUtils.degToRad(camera.fov) / 2) : 0;
    const orthoScale = perspective
      ? 0
      : (area * (camera as OrthographicCamera).zoom) /
        ((camera as OrthographicCamera).top - (camera as OrthographicCamera).bottom);

    const box = new Box3();
    const corner = new Vector3();
    const nearest = new Vector3();
    /**
     * How low and high a tile reaches: from the floor to as high as its terrain does once that's
     * known, else to the tallest.  Every tile taken to be as tall as the tallest peak, once the
     * camera's lower than it, those anywhere near would all look right in front of it, and split at
     * once.  (From the floor, so a camera placed beneath its terrain, before it's there to be placed
     * above, still sees it to load it)
     */
    const reach = (tile: Tile): [number, number] => {
      const range = sphere ? null : untrack(() => this.#options.rangeOf(tile));
      if (!range) return [0, lift];
      const [low, high] = untrack(() => range.map((m) => Number(ctx.zScale(m))));
      return Number.isFinite(low + high) ? [Math.min(0, low), Math.max(0, high)] : [0, lift];
    };
    /**
     * Whether a tile that's out of view is beneath the camera, which is kept above its terrain (on a
     * flat map, in perspective).  Left out, there'd be no ground there to keep it above: so it would
     * come down, see the tile again, be raised out of sight of it, and so on, without end.
     */
    const isBeneath = (tile: Tile) => {
      if (!terrain || !sticky || !perspective || sphere) return false;
      const [x, y, z] = tile;
      const corners = [0, 1].map((i) => place(tileLongitude(x + i, z), tileLatitude(y + i, z), 0));
      if (!corners.flat().every(Number.isFinite)) return false;
      const { x: cx, z: cy } = nearest.copy(camera.position).sub(origin);
      const [[x0, , y0], [x1, , y1]] = corners;
      return (
        cx >= Math.min(x0, x1) &&
        cx < Math.max(x0, x1) &&
        cy >= Math.min(y0, y1) &&
        cy < Math.max(y0, y1)
      );
    };
    /** Whether a tile is in view, and about how many screen pixels across it looks */
    const measure = (tile: Tile) => {
      const [x, y, z] = tile;
      const heights = reach(tile);
      box.makeEmpty();
      let faces = !globeCenter;
      for (const [i, j] of samplesAt(z)) {
        const lon = tileLongitude(x + i, z);
        const lat = tileLatitude(y + j, z);
        // From the ground to the tallest terrain, so a peak beside the view still counts
        for (const height of heights) {
          const [px, up, py] = place(lon, lat, height);
          if (!Number.isFinite(px) || !Number.isFinite(py)) {
            return { visible: false, size: 0, across: 0 };
          }
          box.expandByPoint(corner.set(px, up, py).add(origin));
          if (globeCenter && !faces && height === heights[0]) {
            facing.copy(corner).sub(globeCenter);
            faces = facing.dot(toCamera.copy(camera.position).sub(corner)) > 0;
          }
        }
      }
      if (!faces || !frustum.intersectsBox(box)) return { visible: false, size: 0, across: 0 };
      const across = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
      if (!perspective) return { visible: true, size: across * orthoScale, across };
      const distance = box.clampPoint(camera.position, nearest).distanceTo(camera.position);
      return { visible: true, size: (across * focal) / Math.max(distance, across * 0.25), across };
    };

    /** A tile seen, and those it's split into (in place of it) */
    type Seen = { tile: Tile; parts?: Seen[] };
    /** Those to split, and how many times larger than the size they split at they look */
    const splitting: { seen: Seen; over: number }[] = [];
    let count = 0;
    const visit = (tile: Tile, into: Seen[]) => {
      if (turn && !this.#map.onMap(tile)) return;
      const { visible, size, across } = measure(tile);
      const beneath = !visible && isBeneath(tile);
      if (!visible && !beneath) return;
      const [x, y, z] = tile;
      const key = tile.join('/');
      // Its parts, half as wide, passed too soon to be worth loading - unless they're there
      // already (split at the last pick): moving never takes detail away, only holds more back
      const fleeting =
        speed > 0 && across / 2 / speed < shortestStay && !(sticky && split.has(key));
      const splitAt = !sticky
        ? target
        : leaves.has(key)
          ? target * hysteresis
          : split.has(key)
            ? target / hysteresis
            : target;
      // (Beneath the camera, as fine as it was while in view, so its ground stays as high)
      const splits = beneath ? split.has(key) : size > splitAt && !fleeting;
      const seen: Seen = { tile };
      into.push(seen);
      count++;
      if (splits && z < deepest) {
        splitting.push({ seen, over: beneath ? Infinity : size / splitAt });
      }
    };
    // On a flat Web Mercator map, from the whole world (part of it from the next time around, on one
    // centered elsewhere than longitude 0): the map reaches as far as the camera sees, rather than
    // ending a little past the chart
    const worlds: Tile[] = turn
      ? [
          [Math.floor(turn), 0, 0],
          [Math.floor(turn) + 1, 0, 0],
        ]
      : [[0, 0, 0]];
    const roots: Seen[] = [];
    for (const root of wholeTiles ? worlds : this.#roots) visit(root, roots);
    // (Each split adds three at most)
    while (splitting.length && count + 3 <= mostTiles) {
      let largest = 0;
      for (let i = 1; i < splitting.length; i++) {
        if (splitting[i].over > splitting[largest].over) largest = i;
      }
      const { seen } = splitting.splice(largest, 1)[0];
      const [x, y, z] = seen.tile;
      const parts: Seen[] = (seen.parts = []);
      count--;
      for (const dy of [0, 1]) {
        for (const dx of [0, 1]) visit([x * 2 + dx, y * 2 + dy, z + 1], parts);
      }
    }
    // Side by side, as they're then loaded (rather than coarse ones first, in the order found)
    const result: Tile[] = [];
    const collect = (seen: Seen[]) => {
      for (const { tile, parts } of seen) {
        if (parts) collect(parts);
        else result.push(tile);
      }
    };
    collect(roots);
    return result;
  }
}
